import { runtimeErrorTemplateOwner, runtimeOccurrenceIdsFor, runtimeTemplateIdsByGeneratedId } from "../model/runtimeOccurrence";
import { labelReceiptForText, joiningLabelReceipt, type LabelFontIdentity, type LabelPresentation, type LabelTextReceipt } from "../geometry/labelFontPresentation";
import { resolveTextBackgroundPaint, WHITE_OUTPUT_BACKDROP } from "../model/textBackgroundPaint";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import {
  DEFAULT_SOURCE_LAYER_ID, geometryValueOccurrenceKey, parseDslAuthoredGeometryOperandReference,
  runtimeDescendantIds, runtimeAncestors, selectGeometrySetTemplates, selectGeometrySetOccurrences,
  printPaperDimensions, propertyBindingOccurrenceKey, resolveSourcePublicLayer, sourcePublicLayerSelectionIdentity,
  elementDisplayName, currentOutputNumericInspection, attestOutputGeneratedInspection, type OutputGeneratedPropertyObservation, type DslOutputNumericEvaluationResultTarget
} from "@nuinuicad/nui-language";
import { runtimeDrawableAtStage } from "../geometry/runtimeDrawablePublication";
import { createScalarInspectionCapture, type ScalarInspectionFrame } from "../scalars/scalarInspection";
import { evaluateTypedExpression, type ScalarEvaluationEnvironment } from "../scalars/expressionEvaluator";
import { forGroupGeneratedElementId, forGroupIterationLabel } from "../geometry/forGroupExpansion";
import { generatedOccurrenceRowFor, resolveDocumentGeometryProperty, type SelectedGeneratedPropertyRead } from "../geometry/scalarProgramEvaluation";
import type { ScalarEvaluation,LayoutPlacementTarget,GeometrySetTemplateSelection } from "@nuinuicad/nui-language";
import { buildEvaluationOptions } from "../geometry/productionEvaluationContext";
import { authoredDrawingOrderById, compareAuthoredDrawingOrder, type AuthoredDrawingOrder } from "../geometry/authoredDrawingOrder";
import { evaluateElementsReference } from "../geometry/evaluationEngine";
import { evaluateNumericValue, computedReferencePathValue } from "../geometry/numericExpressions";
import { resolveDerivedPoint } from "../model/pointAnchors";
import type {
  CadElement,
  ComputedBezierCurve,
  ComputedGeometry,
  ComputedJoinedPath,
  ComputedOffsetLine,
  ComputedPolyline,
  ComputedPoint,
  DrawingModifierFillColor,
  DrawingModifierBackground,
  DrawingModifierStroke,
  ElementId,
  EvaluationResult,
  ForGroupGeneratedRow,
  Layout,
  LayoutPlacement,
  NumericValue,
  PrintOutput,
  SvgOutput,
  DrawingModifierThemeRole
} from "../types/geometry";
import type { ComputedGeometryValueOffsetLineSegment, MirrorCopyPreview } from "../geometry/evaluationTypes";
import { effectiveDrawingModifierResolutionsFromResult } from "../model/drawingModifierInspection";
import { isFillEligibleClosedPath } from "../geometry/linePaths";
import { isSelfIntersectingClosedPath } from "../geometry/lineIntersections";
import { isContainerElementType } from "@nuinuicad/nui-language";
import { sewingArtworkTemplates, compiledLayerAssignments, outputDrawableElementTypes, projectEffectiveDrawableLayers, type EffectiveDrawableLayer } from "@nuinuicad/nui-language";
import {
  protectedTextLineWidth,
  resolveLogicalTextLayout,
  positionTextLayoutOffset,
  textAnchorInBlock,
  textBackgroundBounds,
  type TextLayoutBounds,
  TEXT_LAYOUT_ASCENT_EM,
  TEXT_LAYOUT_DESCENT_EM,
  TEXT_LAYOUT_LINE_HEIGHT_EM,
  TEXT_LAYOUT_PROTECTION_PADDING_EM
} from "../geometry/textLayout";

export const PX_TO_MM = 25.4 / 96;
export const OUTPUT_TEXT_NOMINAL_FONT_SIZE_MM = 3;
export const OUTPUT_TEXT_LINE_HEIGHT = TEXT_LAYOUT_LINE_HEIGHT_EM;
export const OUTPUT_TEXT_ASCENT = TEXT_LAYOUT_ASCENT_EM;
export const OUTPUT_TEXT_DESCENT = TEXT_LAYOUT_DESCENT_EM;
export const OUTPUT_TEXT_FONT_FAMILY = "HeiseiKakuGo-W5";

/**
 * Output colors are intentionally independent from the active Canvas theme.
 * These values are the established legacy export appearance and are part of
 * the output contract, not a runtime presentation preference.
 */
export const OUTPUT_PALETTE: Readonly<Record<DrawingModifierThemeRole, string>> = Object.freeze({
  foreground: "#31322f",
  muted: "#53564f",
  accent: "#0f766e",
  info: "#2563eb",
  warning: "#73320d",
  error: "#b91c1c"
});

export const outputPaletteColorForRole = (role: DrawingModifierThemeRole) => OUTPUT_PALETTE[role];

/**
 * The output core is deliberately independent of host APIs.  A host supplies
 * its production evaluator to `evaluateOutputPlan`; the synchronous planner
 * below consumes only the resolved evaluation result.
 */
export type OutputEvaluation = (
  elements: CadElement[],
  options: ReturnType<typeof buildEvaluationOptions>
) => EvaluationResult | Promise<EvaluationResult>;

export type OutputPoint = { x: number; y: number };

export type OutputStroke = {
  widthMm: number;
  style: DrawingModifierStroke["style"];
  colorHex: string;
};

export type OutputFill = {
  colorHex: string;
  opacity: number;
};

export type OutputPathSegment =
  | { kind: "line"; start: OutputPoint; end: OutputPoint }
  | {
      kind: "bezier";
      start: OutputPoint;
      control1: OutputPoint;
      control2: OutputPoint;
      end: OutputPoint;
    }
  | {
      kind: "arc";
      center: OutputPoint;
      radius: number;
      startAngleDeg: number;
      sweepAngleDeg: number;
    };

export type OutputPath = OutputPathSegment & {
  elementId: ElementId;
  name: string;
  stroke: OutputStroke;
  fill?: OutputFill;
};

export type OutputOffsetLine = {
  kind: "offsetLine";
  elementId: ElementId;
  name: string;
  segments: OutputPathSegment[];
  stroke: OutputStroke;
  fill?: OutputFill;
};

export type OutputJoinedPath = {
  kind: "joinedPath";
  elementId: ElementId;
  name: string;
  segments: OutputPathSegment[];
  stroke: OutputStroke;
  fill?: OutputFill;
};

export type OutputPolyline = {
  kind: "polyline";
  elementId: ElementId;
  name: string;
  segments: OutputPathSegment[];
  closed: boolean;
  stroke: OutputStroke;
  fill?: OutputFill;
};

export type OutputTextBackground = {
  colorHex: string;
  /** Local Y-up rectangle relative to the placed first baseline. */
  bounds: TextLayoutBounds;
};

export type OutputText = {
  kind: "text";
  elementId: ElementId;
  name: string;
  text: string;
  anchor: OutputPoint;
  fontSizeMm: number;
  widthMm: number;
  lineWidthsMm: number[];
  lineAdvancesMm: number[][];
  lineClusterLengths: number[][];
  lineHeightMm: number;
  rotationDeg: number;
  mirrorX: boolean;
  colorHex: string;
  background?: OutputTextBackground;
};

export type OutputDrawable = OutputPath | OutputOffsetLine | OutputJoinedPath | OutputPolyline | OutputText;

export type OutputJoiningLabel = {
  text: string;
  fontSizeMm: number;
  rotationDeg: number;
  center: OutputPoint;
  widthMm: number;
  advancesMm: number[];
};

export type OutputBounds = {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
};

export type OutputPlacementPlan = LayoutPlacementTarget & {
  id: string;
  origin: OutputPoint;
  at: OutputPoint;
  scale: number;
  angleDeg: number;
  mirror: boolean | "both";
  drawables: OutputDrawable[];
};

export type OutputGuide = {
  axis: "vertical" | "horizontal";
  positionMm: number;
  label?: OutputJoiningLabel;
};

export type OutputPrintPage = {
  index: number;
  column: number;
  row: number;
  origin: OutputPoint;
  guides: OutputGuide[];
};

export type OutputPrintWarning = { kind: "physical-paper-overflow" };

export type RustOutputPayloadBase = {
  labelFont?: LabelFontIdentity;
  version: 1;
  bounds: OutputBounds;
  drawables: OutputDrawable[];
};

export type RustSvgOutputPayload = RustOutputPayloadBase & {
  kind: "svg";
  widthMm: number;
  heightMm: number;
  contentOrigin: OutputPoint;
};

export type RustPrintOutputPayload = RustOutputPayloadBase & {
  kind: "print";
  paper: { widthMm: number; heightMm: number };
  overlapMm: number;
  stride: OutputPoint;
  pages: OutputPrintPage[];
};

export type OutputPlan = {
  /** null is a current native font-unavailable result, undefined a host-neutral fixture. */
  labelFont?: LabelFontIdentity | null;
  kind: "svg" | "print";
  outputId: string;
  outputName: string;
  layoutId: string;
  /** Exact resolved SVG margin retained for display-only placement rebuilds. */
  marginMm?: number;
  /** True when a valid selector and layout produce no drawable geometry. */
  empty: boolean;
  placements: OutputPlacementPlan[];
  /** Evaluator-proven source template of each actual generated drawable. Not part of the export payload. */
  generatedTemplateEntries?: readonly (readonly [ElementId, ElementId])[];
  drawables: OutputDrawable[];
  renderedBounds: OutputBounds;
  bounds: OutputBounds;
  rustPayload: RustSvgOutputPayload | RustPrintOutputPayload;
  svg?: {
    widthMm: number;
    heightMm: number;
    viewBox: { x: number; y: number; width: number; height: number };
  };
  print?: {
    paper: PrintOutput["paper"];
    orientation: PrintOutput["orientation"];
    paperWidthMm: number;
    paperHeightMm: number;
    overlapMm: number;
    strideXmm: number;
    strideYmm: number;
    columns: number;
    rows: number;
    pages: OutputPrintPage[];
    warning?: OutputPrintWarning | null;
  };
};

export class OutputPlanError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OutputPlanError";
  }
}

const finitePositive = (value: number, label: string) => {
  if (!Number.isFinite(value) || value <= 0) throw new OutputPlanError(`${label} must be finite and greater than zero.`);
  return value;
};

const finiteNonNegative = (value: number, label: string) => {
  if (!Number.isFinite(value) || value < 0) throw new OutputPlanError(`${label} must be finite and non-negative.`);
  return value;
};

const finite = (value: number, label: string) => {
  if (!Number.isFinite(value)) throw new OutputPlanError(`${label} must be finite.`);
  return value;
};

const degToRad = (value: number) => value * Math.PI / 180;

const normalizeAngle = (value: number) => ((value % 360) + 360) % 360;

const addPoint = (left: OutputPoint, right: OutputPoint): OutputPoint => ({ x: left.x + right.x, y: left.y + right.y });

const transformPoint = (
  point: OutputPoint,
  origin: OutputPoint,
  at: OutputPoint,
  scale: number,
  angleDeg: number,
  mirror: boolean
): OutputPoint => {
  const sign = mirror ? -1 : 1;
  const localX = (point.x - origin.x) * scale * sign;
  const localY = (point.y - origin.y) * scale;
  const angle = degToRad(angleDeg);
  return addPoint(at, {
    x: localX * Math.cos(angle) - localY * Math.sin(angle),
    y: localX * Math.sin(angle) + localY * Math.cos(angle)
  });
};

const transformedArc = (
  arc: Extract<OutputPathSegment, { kind: "arc" }>,
  origin: OutputPoint,
  at: OutputPoint,
  scale: number,
  angleDeg: number,
  mirror: boolean
): Extract<OutputPathSegment, { kind: "arc" }> => ({
  kind: "arc",
  center: transformPoint(arc.center, origin, at, scale, angleDeg, mirror),
  radius: Math.abs(scale) * arc.radius,
  startAngleDeg: normalizeAngle(angleDeg + (mirror ? 180 - arc.startAngleDeg : arc.startAngleDeg)),
  sweepAngleDeg: mirror ? -arc.sweepAngleDeg : arc.sweepAngleDeg
});

const transformSegment = (
  segment: OutputPathSegment,
  origin: OutputPoint,
  at: OutputPoint,
  scale: number,
  angleDeg: number,
  mirror: boolean
): OutputPathSegment => {
  if (segment.kind === "line") {
    return {
      kind: "line",
      start: transformPoint(segment.start, origin, at, scale, angleDeg, mirror),
      end: transformPoint(segment.end, origin, at, scale, angleDeg, mirror)
    };
  }
  if (segment.kind === "bezier") {
    return {
      kind: "bezier",
      start: transformPoint(segment.start, origin, at, scale, angleDeg, mirror),
      control1: transformPoint(segment.control1, origin, at, scale, angleDeg, mirror),
      control2: transformPoint(segment.control2, origin, at, scale, angleDeg, mirror),
      end: transformPoint(segment.end, origin, at, scale, angleDeg, mirror)
    };
  }
  return transformedArc(segment, origin, at, scale, angleDeg, mirror);
};

const pointOf = (point: Pick<ComputedPoint, "x" | "y">): OutputPoint => ({ x: finite(point.x, "geometry x"), y: finite(point.y, "geometry y") });

const strokeColor = (stroke: DrawingModifierStroke): string => {
  if (stroke.color.kind === "fixed") {
    if (!/^#[0-9A-Fa-f]{6}$/.test(stroke.color.hex)) {
      throw new OutputPlanError(`Invalid fixed style color: ${stroke.color.hex}`);
    }
    return stroke.color.hex;
  }
  return outputPaletteColorForRole(stroke.color.role);
};

const fillColor = (fill: Exclude<DrawingModifierFillColor, { kind: "none" }>, kind: "fill" | "background" = "fill"): string => {
  if (fill.kind === "fixed") {
    if (!/^#[0-9A-Fa-f]{6}$/.test(fill.hex)) {
      throw new OutputPlanError(`Invalid fixed ${kind} color: ${fill.hex}`);
    }
    return fill.hex;
  }
  return outputPaletteColorForRole(fill.role);
};

const resolvedFillForOutput = (
  elementId: ElementId,
  fill: Exclude<DrawingModifierFillColor, { kind: "none" }>,
  opacity: number
): OutputFill => {
  if (!Number.isFinite(opacity) || opacity < 0 || opacity > 1) {
    throw new OutputPlanError(`Invalid fill opacity for ${elementId}: expected a finite value in the range 0..1.`);
  }
  return { colorHex: fillColor(fill), opacity };
};

const fillFor = (
  geometry: ComputedGeometry,
  elementId: ElementId,
  evaluation: EvaluationResult
): OutputFill | undefined => {
  if (!isFillEligibleClosedPath(geometry)) return undefined;
  if (isSelfIntersectingClosedPath(geometry)) return undefined;
  const resolution = effectiveDrawingModifierResolutionsFromResult(evaluation).get(elementId);
  const fill = resolution?.fill.value;
  if (!fill || fill.kind === "none") return undefined;
  return resolvedFillForOutput(elementId, fill, resolution?.fillOpacity.value ?? 1);
};

const resolvedStrokeForOutput = (elementId: ElementId, resolved: DrawingModifierStroke): OutputStroke => {
  finiteNonNegative(resolved.widthPx, `style width for ${elementId}`);
  return {
    widthMm: resolved.widthPx * PX_TO_MM,
    style: resolved.style,
    colorHex: strokeColor(resolved)
  };
};

const strokeFor = (elementId: ElementId, evaluation: EvaluationResult): OutputStroke => {
  const resolved = evaluation.effectiveDrawingModifierStrokes?.get(elementId);
  return resolved ? resolvedStrokeForOutput(elementId, resolved)
    : { widthMm: PX_TO_MM, style: "solid", colorHex: OUTPUT_PALETTE.foreground };
};

const geometryPath = (geometry: ComputedGeometry): OutputPathSegment | null => {
  if (geometry.kind === "line") {
    return { kind: "line", start: pointOf(geometry.start), end: pointOf(geometry.end) };
  }
  if (geometry.kind === "arcLine") {
    return {
      kind: "arc",
      center: pointOf(geometry.center),
      radius: finitePositive(geometry.radius, "arc radius"),
      startAngleDeg: finite(geometry.startAngleDeg, "arc start angle"),
      sweepAngleDeg: finite(geometry.sweepAngleDeg, "arc sweep")
    };
  }
  if (geometry.kind === "bezierCurve") {
    return null;
  }
  return null;
};

const bezierSegments = (geometry: ComputedBezierCurve): OutputPathSegment[] => geometry.segments.map((segment) => ({
  kind: "bezier" as const,
  start: pointOf(segment.start),
  control1: { x: finite(segment.control1.x, "Bezier control x"), y: finite(segment.control1.y, "Bezier control y") },
  control2: { x: finite(segment.control2.x, "Bezier control x"), y: finite(segment.control2.y, "Bezier control y") },
  end: pointOf(segment.end)
}));

type OutputConvertibleSegment = Pick<ComputedOffsetLine | ComputedJoinedPath, "segments">["segments"][number] | ComputedGeometryValueOffsetLineSegment;

const offsetSegments = (geometry: { segments: readonly OutputConvertibleSegment[] }): OutputPathSegment[] => geometry.segments.map((segment): OutputPathSegment => {
  if (segment.kind === "line") return { kind: "line", start: pointOf(segment.start), end: pointOf(segment.end) };
  if (segment.kind === "bezier") {
    return {
      kind: "bezier",
      start: pointOf(segment.start),
      control1: { x: finite(segment.control1.x, "offset Bezier control x"), y: finite(segment.control1.y, "offset Bezier control y") },
      control2: { x: finite(segment.control2.x, "offset Bezier control x"), y: finite(segment.control2.y, "offset Bezier control y") },
      end: pointOf(segment.end)
    };
  }
  return {
    kind: "arc",
    center: pointOf(segment.center),
    radius: finitePositive(segment.radius, "offset arc radius"),
    startAngleDeg: finite(segment.startAngleDeg, "offset arc start angle"),
    sweepAngleDeg: finite(segment.sweepAngleDeg, "offset arc sweep")
  };
});

const polylineSegments = (geometry: ComputedPolyline): OutputPathSegment[] => geometry.segments.map((segment) => ({
  kind: "line" as const,
  start: pointOf(segment.start),
  end: pointOf(segment.end)
}));

export type DeterministicTextLayout = {
  lineWidthsMm: number[];
  lineAdvancesMm: number[][];
  widthMm: number;
};

/**
 * Fixed output text metrics.  The encoders consume these resolved advances;
 * neither browser layout nor an OS font installation owns output geometry.
 */
export const deterministicTextLayout = (text: string, fontSizeMm: number, receipt?: LabelTextReceipt): DeterministicTextLayout => {
  const layout = resolveLogicalTextLayout(text, fontSizeMm, receipt);
  const lineAdvancesMm = layout.lines.map((line) => [...line.codepointAdvances]);
  const lineWidthsMm = layout.lines.map((line) => line.width);
  return { lineWidthsMm, lineAdvancesMm, widthMm: layout.width };
};

export const deterministicTextWidthMm = (text: string, fontSizeMm: number) => deterministicTextLayout(text, fontSizeMm).widthMm;

const textBoundsFor = ({
  anchor,
  fontSizeMm,
  lineWidthsMm,
  lineHeightMm,
  rotationDeg,
  mirrorX
}: Pick<OutputText, "anchor" | "fontSizeMm" | "lineWidthsMm" | "lineHeightMm" | "rotationDeg" | "mirrorX">): OutputBounds => {
  const ascent = fontSizeMm * OUTPUT_TEXT_ASCENT;
  const descent = fontSizeMm * OUTPUT_TEXT_DESCENT;
  const corners = lineWidthsMm.flatMap((width, index) => {
    const baselineY = -index * lineHeightMm;
    return [
      { x: 0, y: baselineY - descent },
      { x: width, y: baselineY - descent },
      { x: 0, y: baselineY + ascent },
      { x: width, y: baselineY + ascent }
    ];
  }).map((corner) => transformPoint(corner, { x: 0, y: 0 }, anchor, 1, rotationDeg, mirrorX));
  return boundsFromPoints(corners);
};

const textBounds = (text: OutputText): OutputBounds => textBoundsFor(text);

/** Extra local breathing room for natural SVG glyphs; PDF and the shared
 * logical label bounds still use the existing deterministic metrics. */
const svgLabelProtectionBounds = (text: OutputText, nativeFixedCell = false): OutputBounds => {
  const { fontSizeMm, lineWidthsMm, lineAdvancesMm, lineHeightMm, anchor, rotationDeg, mirrorX } = text;
  const pad = TEXT_LAYOUT_PROTECTION_PADDING_EM * fontSizeMm;
  const corners = text.text.replace(/\r\n?/g, "\n").split("\n").flatMap((line, index) => {
    if (line.length === 0) return [];
    const width = nativeFixedCell ? lineWidthsMm[index] ?? 0 : protectedTextLineWidth(fontSizeMm, lineWidthsMm[index] ?? 0, lineAdvancesMm[index] ?? []);
    const baselineY = -index * lineHeightMm;
    const top = baselineY + fontSizeMm * OUTPUT_TEXT_ASCENT + pad;
    const bottom = baselineY - fontSizeMm * OUTPUT_TEXT_DESCENT - pad;
    return [
      { x: -pad, y: bottom }, { x: width + pad, y: bottom },
      { x: -pad, y: top }, { x: width + pad, y: top }
    ];
  });
  return boundsFromPoints(corners.map(point =>
    transformPoint(point, { x: 0, y: 0 }, anchor, 1, rotationDeg, mirrorX)
  ));
};

const emptyBounds = (): OutputBounds => ({ minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity, width: 0, height: 0 });

const boundsFromPoints = (points: readonly OutputPoint[]): OutputBounds => {
  if (!points.length) return emptyBounds();
  const minX = Math.min(...points.map((point) => point.x));
  const minY = Math.min(...points.map((point) => point.y));
  const maxX = Math.max(...points.map((point) => point.x));
  const maxY = Math.max(...points.map((point) => point.y));
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
};

const mergeBounds = (left: OutputBounds, right: OutputBounds): OutputBounds => {
  if (!Number.isFinite(left.minX)) return right;
  if (!Number.isFinite(right.minX)) return left;
  return boundsFromPoints([
    { x: left.minX, y: left.minY },
    { x: left.maxX, y: left.maxY },
    { x: right.minX, y: right.minY },
    { x: right.maxX, y: right.maxY }
  ]);
};

const expandBounds = (bounds: OutputBounds, amount: number): OutputBounds => {
  if (!Number.isFinite(bounds.minX)) return bounds;
  return {
    minX: bounds.minX - amount,
    minY: bounds.minY - amount,
    maxX: bounds.maxX + amount,
    maxY: bounds.maxY + amount,
    width: bounds.width + amount * 2,
    height: bounds.height + amount * 2
  };
};

// The private formal SVG boundary cannot accept a finite-looking union
// after a primitive lost its analytic extents. Legacy callers retain their
// original calculation; strict SVG callers validate the same intermediates.
const representableBounds = (bounds: OutputBounds, label: string): OutputBounds => {
  if (!Object.values(bounds).every(Number.isFinite) || bounds.minX > bounds.maxX || bounds.minY > bounds.maxY ||
      bounds.width < 0 || bounds.height < 0) {
    throw new OutputPlanError(`Unrepresentable formal SVG ${label} bounds.`);
  }
  return bounds;
};

const representableExpansion = (bounds: OutputBounds, amount: number, label: string): OutputBounds => {
  finiteNonNegative(amount, `formal SVG ${label}`);
  const expanded = representableBounds(expandBounds(bounds, amount), label);
  if (amount > 0 && !(expanded.minX < bounds.minX && expanded.minY < bounds.minY &&
      expanded.maxX > bounds.maxX && expanded.maxY > bounds.maxY &&
      expanded.width > bounds.width && expanded.height > bounds.height)) {
    throw new OutputPlanError(`Unrepresentable formal SVG ${label} expansion.`);
  }
  return expanded;
};

const cubicAt = (p0: number, p1: number, p2: number, p3: number, t: number) => {
  const one = 1 - t;
  return one ** 3 * p0 + 3 * one ** 2 * t * p1 + 3 * one * t ** 2 * p2 + t ** 3 * p3;
};

const cubicExtrema = (p0: number, p1: number, p2: number, p3: number, strict = false) => {
  const a = -p0 + 3 * p1 - 3 * p2 + p3;
  const b = 2 * (p0 - 2 * p1 + p2);
  const c = p1 - p0;
  const roots: number[] = [];
  if (strict) for (const coefficient of [a, b, c]) finite(coefficient, "formal SVG cubic coefficient");
  if (Math.abs(a) < 1e-12) {
    if (Math.abs(b) >= 1e-12) roots.push(-c / b);
  } else {
    const discriminant = b * b - 4 * a * c;
    if (strict) finite(discriminant, "formal SVG cubic discriminant");
    if (discriminant >= 0) {
      const divisor = 2 * a;
      if (strict) finite(divisor, "formal SVG cubic root divisor");
      roots.push((-b + Math.sqrt(discriminant)) / divisor, (-b - Math.sqrt(discriminant)) / divisor);
    }
  }
  // A NaN or infinite root must not disappear through the ordinary filter.
  if (strict) for (const root of roots) finite(root, "formal SVG cubic root");
  return roots.filter((root) => root > 0 && root < 1);
};

const pathBoundsFromPoints = (points: readonly OutputPoint[], strict: boolean, kind: OutputPathSegment["kind"]) => {
  const result = boundsFromPoints(points);
  return strict ? representableBounds(result, kind) : result;
};

const segmentBounds = (segment: OutputPathSegment, strict = false): OutputBounds => {
  if (segment.kind === "line") return pathBoundsFromPoints([segment.start, segment.end], strict, segment.kind);
  if (segment.kind === "bezier") {
    const xs = [0, 1, ...cubicExtrema(segment.start.x, segment.control1.x, segment.control2.x, segment.end.x, strict)];
    const ys = [0, 1, ...cubicExtrema(segment.start.y, segment.control1.y, segment.control2.y, segment.end.y, strict)];
    const parameters = [...new Set([...xs, ...ys])];
    return pathBoundsFromPoints(parameters.map((t) => ({
      x: cubicAt(segment.start.x, segment.control1.x, segment.control2.x, segment.end.x, t),
      y: cubicAt(segment.start.y, segment.control1.y, segment.control2.y, segment.end.y, t)
    })), strict, segment.kind);
  }
  const angles = [segment.startAngleDeg, segment.startAngleDeg + segment.sweepAngleDeg];
  const sweep = Math.abs(segment.sweepAngleDeg);
  if (sweep >= 360) angles.push(0, 90, 180, 270);
  else for (const candidate of [0, 90, 180, 270]) {
    const delta = ((candidate - segment.startAngleDeg) % 360 + 360) % 360;
    if (segment.sweepAngleDeg >= 0 ? delta <= sweep : delta === 0 || 360 - delta <= sweep) angles.push(candidate);
  }
  const bounds = pathBoundsFromPoints(angles.map((angle) => ({
    x: segment.center.x + segment.radius * Math.cos(degToRad(angle)),
    y: segment.center.y + segment.radius * Math.sin(degToRad(angle))
  })), strict, segment.kind);
  if (strict && segment.sweepAngleDeg !== 0 && bounds.width === 0 && bounds.height === 0) {
    throw new OutputPlanError("Unrepresentable formal SVG arc bounds collapse.");
  }
  return bounds;
};

const drawableBoundsParts = (drawable: OutputDrawable, strict = false): { geometryBounds: OutputBounds; renderedBounds: OutputBounds } => {
  if (drawable.kind === "text") {
    const bounds = textBounds(drawable);
    const background = drawable.background?.bounds;
    if (!background) return { geometryBounds: bounds, renderedBounds: bounds };
    const corners = [background.minX, background.maxX].flatMap(x => [background.minY, background.maxY].map(y =>
      transformPoint({ x, y }, { x: 0, y: 0 }, drawable.anchor, 1, drawable.rotationDeg, drawable.mirrorX)
    ));
    return { geometryBounds: bounds, renderedBounds: mergeBounds(bounds, boundsFromPoints(corners)) };
  }
  const paths = drawable.kind === "offsetLine" || drawable.kind === "joinedPath" || drawable.kind === "polyline" ? drawable.segments : [drawable];
  let geometryBounds = emptyBounds();
  for (const path of paths) {
    geometryBounds = mergeBounds(geometryBounds, segmentBounds(path, strict));
    if (strict) representableBounds(geometryBounds, "drawable union");
  }
  const halfStroke = drawable.stroke.widthMm / 2;
  if (strict) {
    representableBounds(geometryBounds, "drawable geometry");
    finiteNonNegative(drawable.stroke.widthMm, "formal SVG stroke width");
    if (drawable.stroke.widthMm > 0 && halfStroke === 0) {
      throw new OutputPlanError("Unrepresentable formal SVG stroke expansion.");
    }
  }
  return {
    geometryBounds,
    renderedBounds: strict
      ? representableExpansion(geometryBounds, halfStroke, "stroke")
      : expandBounds(geometryBounds, halfStroke)
  };
};

const drawableBounds = (drawable: OutputDrawable): OutputBounds => drawableBoundsParts(drawable).renderedBounds;

export const outputDrawableBounds = drawableBounds;

/** Already-selected local geometry. The caller owns selection, native
 * occurrence custody and paint eligibility; this data does not prove them. */
export type ResolvedPathRecipe =
  | { kind: "paths"; segments: readonly OutputPathSegment[] }
  | { kind: "offsetLine" | "joinedPath"; segments: readonly OutputPathSegment[] }
  | { kind: "polyline"; segments: readonly OutputPathSegment[]; closed: boolean };

type PlacementTransform = { origin: OutputPoint; at: OutputPoint; scale: number; angleDeg: number; mirror: boolean };

// A positive affine scale cannot identify two previously distinct points.
// In a strict private projection, exact coordinate collapse means the
// representation lost part of the selected primitive. Already coincident
// authored points are not an error.
const requireRepresentablePlacement = (source: OutputPathSegment, placed: OutputPathSegment) => {
  if (source.kind === "arc" || placed.kind === "arc") return;
  const points = (segment: Exclude<OutputPathSegment, { kind: "arc" }>) =>
    segment.kind === "line" ? [segment.start, segment.end] : [segment.start, segment.control1, segment.control2, segment.end];
  const local = points(source), transformed = points(placed);
  const same = (a: OutputPoint, b: OutputPoint) => a.x === b.x && a.y === b.y;
  for (let i = 0; i < local.length; i++) {
    for (let j = 0; j < i; j++) {
      if (!same(local[i], local[j]) && same(transformed[i], transformed[j])) {
        throw new OutputPlanError(`Unrepresentable formal SVG ${source.kind} placement collapse.`);
      }
    }
  }
};

/** Canonical physical transform of resolved paths, independent of the input
 * evaluator. No selection, public source authority or output admission. */
export function placeResolvedPathRecipe(
  recipe: ResolvedPathRecipe,
  elementId: ElementId,
  name: string,
  stroke: OutputStroke,
  fill: OutputFill | undefined,
  transform: PlacementTransform,
  representableSvg?: true
): OutputDrawable[] {
  // A selected resolved path must have actual drawable segments. A valid
  // empty selection is represented by no recipes, never an empty placeholder.
  if (!recipe.segments.length) throw new OutputPlanError(`Selected path ${name} has no resolved segments.`);
  const finalStroke = { ...stroke };
  const presentation = fill ? { fill } : {};
  const segments = recipe.segments.map((segment) => {
    const placed = transformSegment(segment, transform.origin, transform.at, transform.scale, transform.angleDeg, transform.mirror);
    if (representableSvg) requireRepresentablePlacement(segment, placed);
    return placed;
  });
  if (recipe.kind === "paths") {
    return segments.map((segment) => ({ ...segment, elementId, name, stroke: finalStroke, ...presentation }));
  }
  if (recipe.kind === "polyline") {
    return [{ kind: "polyline", elementId, name, segments, closed: recipe.closed, stroke: finalStroke, ...presentation }];
  }
  return [{ kind: recipe.kind, elementId, name, segments, stroke: finalStroke, ...presentation }];
}

/** Both sides retain authored order; text is omitted only on the reflected
 * side of an explicit "both" placement, not for mirror:true alone. */
export const placementSides = (
  mirror: boolean | "both",
  drawablesForSide: (mirrored: boolean, omitText: boolean) => OutputDrawable[]
): OutputDrawable[] => mirror === "both"
  ? [...drawablesForSide(false, false), ...drawablesForSide(true, true)]
  : drawablesForSide(mirror, false);

const resolvedGeometryRecipe = (geometry: ComputedGeometry): ResolvedPathRecipe | undefined => {
  if (geometry.kind === "line" || geometry.kind === "arcLine") {
    const path = geometryPath(geometry);
    return path ? { kind: "paths", segments: [path] } : undefined;
  }
  if (geometry.kind === "bezierCurve") return { kind: "paths", segments: bezierSegments(geometry) };
  if (geometry.kind === "offsetLine" || geometry.kind === "joinedPath") {
    return { kind: geometry.kind, segments: offsetSegments(geometry) };
  }
  if (geometry.kind === "polyline") return { kind: "polyline", segments: polylineSegments(geometry), closed: geometry.closed };
  return undefined;
};

const outputGeometryFor = (
  geometry: ComputedGeometry,
  elementId: ElementId,
  name: string,
  stroke: OutputStroke,
  fill: OutputFill | undefined,
  backgroundPaint: DrawingModifierBackground | undefined,
  transform: PlacementTransform,
  labelPresentation?: LabelPresentation
): OutputDrawable[] => {
  const recipe = resolvedGeometryRecipe(geometry);
  // Preserve the legacy evaluator adapter's empty-path suppression.
  // It does not establish the stronger selected-recipe completeness proof.
  if (recipe) return recipe.segments.length
    ? placeResolvedPathRecipe(recipe, elementId, name, stroke, fill, transform)
    : [];
  const finalStroke = { ...stroke };
  if (geometry.kind === "text" && geometry.anchor) {
    const authoredFontSizeMm = finitePositive(geometry.fontSize, `font size for ${elementId}`);
    const fontSizeMm = authoredFontSizeMm * transform.scale;
    const receipt = labelReceiptForText(labelPresentation, geometry.text);
    if (labelPresentation && (!labelPresentation.face || !receipt)) {
      throw new OutputPlanError(labelPresentation.error ?? "The local label font does not support this output text.");
    }
    const textLayout = resolveLogicalTextLayout(geometry.text, fontSizeMm, receipt);
    const paint = resolveTextBackgroundPaint(backgroundPaint, WHITE_OUTPUT_BACKDROP);
    const background = paint ? textBackgroundBounds(textLayout, receipt !== undefined) : undefined;
    const baselineOffset = fontSizeMm * TEXT_LAYOUT_ASCENT_EM;
    const authoredAnchor = pointOf(geometry.anchor);
    const labelAngle = (geometry.angleDeg ?? 0) % 360;
    const anchorInBlock = geometry.anchorPosition && geometry.anchorPosition !== "topLeft"
      ? textAnchorInBlock(resolveLogicalTextLayout(geometry.text, authoredFontSizeMm, receipt), geometry.anchorPosition)
      : { x: 0, y: 0 };
    const baseline = positionTextLayoutOffset(
      { x: 0, y: -authoredFontSizeMm * TEXT_LAYOUT_ASCENT_EM }, anchorInBlock, labelAngle
    );
    return [{
      kind: "text",
      elementId,
      name,
      text: geometry.text,
      anchor: transformPoint(
        { x: authoredAnchor.x + baseline.x, y: authoredAnchor.y + baseline.y },
        transform.origin,
        transform.at,
        transform.scale,
        transform.angleDeg,
        transform.mirror
      ),
      fontSizeMm,
      widthMm: textLayout.width,
      lineWidthsMm: textLayout.lines.map((line) => line.width),
      lineAdvancesMm: textLayout.lines.map((line) => [...line.codepointAdvances]),
      lineClusterLengths: textLayout.lines.map((line) => line.graphemeRuns.map((run) => run.codepointLength)),
      lineHeightMm: fontSizeMm * OUTPUT_TEXT_LINE_HEIGHT,
      rotationDeg: normalizeAngle(transform.angleDeg + (transform.mirror ? -labelAngle : labelAngle)),
      mirrorX: transform.mirror,
      colorHex: finalStroke.colorHex,
      ...(background && paint ? { background: {
        colorHex: fillColor(paint, "background"),
        bounds: {
          ...background, minY: background.minY + baselineOffset, maxY: background.maxY + baselineOffset
        }
      } } : {})
    }];
  }
  return [];
};

const descendants = (elements: readonly CadElement[], groupId: ElementId) =>
  new Set<ElementId>([groupId, ...runtimeDescendantIds(elements, groupId)]);

type PlacementSelection = {
  templateIds: ReadonlySet<ElementId>;
  geometrySet?: Extract<GeometrySetTemplateSelection,{status:"ready"}>;
};
const resolvePlacementSelection=(
  compiled:LastGoodDslDocument,placement:Layout["placements"][number],elementsById:ReadonlyMap<ElementId,CadElement>
):PlacementSelection=>{
  if(placement.geometrySetTarget){
    const selection=selectGeometrySetTemplates(compiled,{groupStatementId:placement.geometrySetTarget.statementId,instancePath:[]});
    if(selection.status!=="ready")throw new OutputPlanError(`Placement ${placement.id} has unresolved Group selection ${placement.geometrySetTarget.reference}.`);
    return{templateIds:new Set(selection.members.map(member=>member.templateElementId)),geometrySet:selection};
  }
  const group=elementsById.get(placement.groupId);
  if(!group||(group.type!=="group"&&group.type!=="moduleInstance"))
    throw new OutputPlanError(`Placement ${placement.id} has unresolved group ownership ${placement.groupId}.`);
  return{templateIds:descendants(compiled.document.elements,placement.groupId)};
};

const validateElementOwnership = (elements: readonly CadElement[]) => {
  const byId = new Map<ElementId, CadElement>();
  for (const element of elements) {
    if (byId.has(element.id)) throw new OutputPlanError(`Document contains duplicate element identity ${element.id}.`);
    byId.set(element.id, element);
  }
  for (const element of elements) {
    let parentId = element.parentGroupId;
    const visited = new Set<ElementId>([element.id]);
    while (parentId) {
      if (!visited.add(parentId)) throw new OutputPlanError(`Document contains a parent cycle at ${parentId}.`);
      const parent = byId.get(parentId);
      if (!parent) throw new OutputPlanError(`Element ${element.id} has unresolved parent ownership ${parentId}.`);
      if (!isContainerElementType(parent.type)) throw new OutputPlanError(`Element ${element.id} has non-container parent ${parentId}.`);
      parentId = parent.parentGroupId;
    }
  }
  return byId;
};

const exactInstancePath = (actual: readonly string[], expected: readonly string[]) =>
  actual.length === expected.length && expected.every((value, i) => value === actual[i]);

const selectedOutputLayerIdentities = (compiledDocument: LastGoodDslDocument, output: PrintOutput | SvgOutput) => {
  if (!Array.isArray(output.layers) || output.layers.length === 0) {
    throw new OutputPlanError("Output requires at least one selected source layer.");
  }
  const declaredLayers = new Map((compiledDocument.sourceLexicalNamespace?.layerDeclarations ?? [])
    .map((layer) => [layer.statementId, layer] as const));
  const identities = new Set<string>();
  const ordinary = new Set<string>();
  const allByName = new Set<string>();
  const expectedOutput = ("paper" in output ? compiledDocument.document.printOutputs : compiledDocument.document.svgOutputs)
    .find(entry => entry.id === output.id);
  const publicByLayer = new Map<string, { instancePath: readonly string[]; documentId?: string }[]>();
  for (const layer of output.layers) {
    if (layer?.kind === "allByName") {
      const authored = expectedOutput?.layers.some(entry => entry.kind === "allByName" && entry.name === layer.name &&
        entry.sourceSpan.start === layer.sourceSpan?.start && entry.sourceSpan.end === layer.sourceSpan?.end);
      if (!authored || allByName.has(layer.name)) {
        throw new OutputPlanError("Output contains a malformed or duplicate by-name layer selector.");
      }
      allByName.add(layer.name);
      continue;
    }
    if (
      !layer ||
      typeof layer.identity !== "string" || !layer.identity ||
      typeof layer.name !== "string" || !layer.name ||
      typeof layer.scopeId !== "string" || !layer.scopeId ||
      typeof layer.reference !== "string" || !layer.reference || layer.reference.startsWith("@") ||
      !Number.isInteger(layer.sourceSpan?.start) || layer.sourceSpan.start < 0 ||
      !Number.isInteger(layer.sourceSpan?.end) || layer.sourceSpan.end <= layer.sourceSpan.start ||
      identities.has(layer.identity)
    ) {
      throw new OutputPlanError("Output contains a malformed or duplicate source layer reference.");
    }
    if (layer.publicLayer) {
      const authority = compiledDocument.sourceLexicalNamespace;
      const analysis = compiledDocument.moduleSemanticAnalysis;
      const parsed = parseDslAuthoredGeometryOperandReference(layer.reference);
      const member = parsed?.postfix?.length === 1 ? parsed.postfix[0] : undefined;
      const authored = expectedOutput?.layers.some(entry => entry.publicLayer && entry.reference === layer.reference &&
        entry.sourceSpan.start === layer.sourceSpan.start && entry.sourceSpan.end === layer.sourceSpan.end);
      const proof = authored && authority && analysis && parsed && member?.kind === "member" && !member.optional
        ? resolveSourcePublicLayer(authority, outputSourceIndex(compiledDocument, output.id), parsed.path, member.name,
            analysis, compiledDocument.moduleRuntimeContext)
        : null;
      const actual = layer.publicLayer;
      if (!proof || layer.identity !== sourcePublicLayerSelectionIdentity(proof.instancePath, proof.documentId, proof.declaration.statementId) ||
          layer.name !== proof.declaration.name || layer.scopeId !== proof.declaration.scopeId ||
          !Array.isArray(actual.instancePath) || !exactInstancePath(actual.instancePath, proof.instancePath) ||
          actual.documentId !== proof.documentId || actual.layerStatementId !== proof.declaration.statementId ||
          actual.receiverStatementId !== proof.instance.statementId || actual.moduleStatementId !== proof.definition.statementId ||
          actual.slotBlockStatementId !== proof.slot.blockStatementId ||
          actual.slotEntryIndex !== proof.slot.entryIndex || actual.slotName !== proof.slot.name) {
        throw new OutputPlanError(`Output layer reference ${layer.reference} has unresolved public ownership.`);
      }
      const selections = publicByLayer.get(actual.layerStatementId) ?? [];
      selections.push({ instancePath: proof.instancePath, documentId: proof.documentId });
      publicByLayer.set(actual.layerStatementId, selections);
      identities.add(layer.identity);
      continue;
    }
    if (layer.identity === DEFAULT_SOURCE_LAYER_ID) {
      if (layer.name !== "default" || layer.scopeId !== "builtin" || layer.reference !== "default") {
        throw new OutputPlanError("Output contains a malformed built-in default layer reference.");
      }
    } else {
      const declaration = declaredLayers.get(layer.identity);
      if (!declaration || declaration.kind !== "layer" || declaration.name !== layer.name || declaration.scopeId !== layer.scopeId) {
        throw new OutputPlanError(`Output layer reference ${layer.reference} has unresolved declaration ownership.`);
      }
    }
    identities.add(layer.identity);
    ordinary.add(layer.identity);
  }
  return { ordinary, publicByLayer, allByName };
};

const hasKnownSourceLayerIdentity = (compiledDocument: LastGoodDslDocument, identity: string) => {
  if (identity === DEFAULT_SOURCE_LAYER_ID) return true;
  if (compiledDocument.sourceLexicalNamespace?.layerDeclarations.some((layer) => layer.statementId === identity)) return true;

  const runtime = compiledDocument.moduleRuntimeContext;
  if (!runtime?.valid) return false;
  for (const sourceDocument of runtime.documentsById.values()) {
    if (sourceDocument.documentId === runtime.rootDocumentId) continue;
    if (sourceDocument.sourceLexicalNamespace.layerDeclarations.some((layer) => layer.statementId === identity)) return true;
  }
  return false;
};

const dependencyEndpointId = (endpoint: { kind: string; id: string }) => `${endpoint.kind}:${endpoint.id}`;

const dependencyClosureFor = (
  roots: ReadonlySet<ElementId>,
  graph: NonNullable<LastGoodDslDocument["typedDependencyGraph"]>
) => {
  const closure = new Set<string>();
  const pending = [...roots].map((id) => `element:${id}`);
  while (pending.length) {
    const current = pending.pop()!;
    if (closure.has(current)) continue;
    closure.add(current);
    for (const edge of graph.directByEndpointId.get(current) ?? []) pending.push(dependencyEndpointId(edge.to));
  }
  return closure;
};

/** A selected inactive drawable still requires its reached control path,
 * but no dependency of a branch that the actual evaluator ruled out. A
 * missing or malformed occurrence/trace is not evidence of inactivity. */
const reachedOutputSelectionRoots = (
  element: CadElement,
  ancestors: readonly CadElement[],
  evaluation: EvaluationResult,
  elementsById: ReadonlyMap<ElementId, CadElement>,
  row?: ForGroupGeneratedRow
): readonly ElementId[] => {
  const all = [element.id, ...ancestors.map(ancestor => ancestor.id)];
  const runtimeId = row?.generatedElementId ?? element.id;
  if (!evaluation.conditionInactiveElementIds?.has(runtimeId)) return all;
  const runtimeIds = row ? runtimeOccurrenceIdsFor(element, elementsById, row) : undefined;
  if (row && !runtimeIds) return all;
  const chain = [...ancestors].reverse().concat(element);
  const reached: ElementId[] = [];
  for (let index = 0; index < chain.length - 1; index++) {
    const ancestor = chain[index]!;
    reached.push(ancestor.id);
    if (ancestor.type !== "conditionalGroup") continue;
    const controlId = runtimeIds?.get(ancestor.id) ?? ancestor.id;
    const outcome = evaluation.conditionEvaluationTraces?.get(controlId)?.finalEvaluation;
    if (!outcome) return all;
    if (outcome.status === "error") return reached;
    if (outcome.value.kind !== "boolean") return all;
    const branch = chain[index + 1]!.conditionalBranch ?? "then";
    if (branch !== (outcome.value.value ? "then" : "else")) return reached;
  }
  return all;
};

const outputSelectionRoots = (
  compiledDocument: LastGoodDslDocument,
  layout: Layout,
  selectsLayer: (elementId: ElementId, membership: EffectiveDrawableLayer) => boolean,
  elementsById: ReadonlyMap<ElementId, CadElement>,
  evaluation: EvaluationResult,
  membershipFor: (elementId: ElementId) => EffectiveDrawableLayer | undefined,
  placementSelections:ReadonlyMap<string,PlacementSelection>
) => {
  const roots = new Set<ElementId>();
  const requiredMirrorCopyOwnerIds = new Set<ElementId>();
  const effectivelyVisible = evaluation.effectiveVisibleElementIds;
  if (!effectivelyVisible) throw new OutputPlanError("Output drawable activity cannot be attributed safely.");
  const generatedRowsByTemplate = new Map<ElementId, ForGroupGeneratedRow[]>();
  const generatedTemplateById = runtimeTemplateIdsByGeneratedId(evaluation.forGroupGeneratedRows);
  const failedRuntimeOwners = new Set(evaluation.errors.map(error =>
    runtimeErrorTemplateOwner(error, generatedTemplateById)));
  for (const row of evaluation.forGroupGeneratedRows ?? []) {
    generatedRowsByTemplate.set(row.templateElementId, [
      ...(generatedRowsByTemplate.get(row.templateElementId) ?? []),
      row
    ]);
  }
  for (const placement of layout.placements) {
    const selection=placementSelections.get(placement.id);
    if(!selection)throw new OutputPlanError(`Placement ${placement.id} has no selection proof.`);
    for (const elementId of selection.templateIds) {
      const element = elementsById.get(elementId);
      if (!element ||evaluation.calculationOnlyElementIds?.has(elementId)|| !outputDrawableElementTypes.has(element.type)) continue;
      const membership = membershipFor(elementId);
      if (!membership) {
        throw new OutputPlanError(`Drawable ${elementId} has unresolved source layer membership.`);
      }
      if (!hasKnownSourceLayerIdentity(compiledDocument, membership.layerIdentity)) {
        throw new OutputPlanError(`Drawable ${elementId} has unresolved source layer ownership.`);
      }
      if (!selectsLayer(elementId, membership)) continue;
      const generatedRows = generatedRowsByTemplate.get(elementId);
      const ancestors = runtimeAncestors(elementsById, element);
      const insideForGroup = ancestors.some(parent => parent.type === "forGroup");
      // No materialized rows is not evidence of a failed generator: an
      // outer loop can be legitimately empty, so its inner bound never ran.
      // Retain only actual evaluator-attributed failed controlling owners,
      // normalized through the same generated-row provenance as the later
      // error-scope check. Never demand an unevaluated template or bound.
      if (insideForGroup && effectivelyVisible.has(elementId) &&
          !evaluation.conditionInactiveElementIds?.has(elementId)) {
        for (const ancestor of ancestors) {
          if (failedRuntimeOwners.has(ancestor.id)) roots.add(ancestor.id);
        }
      }
      if (generatedRows?.length) {
        const visibleRows = generatedRows.filter(row => effectivelyVisible.has(row.generatedElementId));
        for (const row of visibleRows) {
          for (const id of reachedOutputSelectionRoots(element, ancestors, evaluation, elementsById, row)) roots.add(id);
          if (element.type === "symmetricCopyLine" &&
              !evaluation.conditionInactiveElementIds?.has(row.generatedElementId) &&
              !evaluation.conditionInactiveElementIds?.has(elementId)) requiredMirrorCopyOwnerIds.add(row.generatedElementId);
        }
      } else if (!insideForGroup && effectivelyVisible.has(elementId)) {
        for (const id of reachedOutputSelectionRoots(element, ancestors, evaluation, elementsById)) roots.add(id);
        if (element.type === "symmetricCopyLine" && !evaluation.conditionInactiveElementIds?.has(elementId)) {
          requiredMirrorCopyOwnerIds.add(elementId);
        }
      }
    }
  }
  return { roots, requiredMirrorCopyOwnerIds };
};

const assertRequiredMirrorCopyPreviews = (ownerIds: ReadonlySet<ElementId>, evaluation: EvaluationResult) => {
  for (const ownerId of ownerIds) {
    const preview = evaluation.mirrorCopyPreviews?.get(ownerId);
    if (!preview || !Array.isArray(preview.groups) || preview.groups.some((group) => !group || !Array.isArray(group.segments))) {
      throw new OutputPlanError(`MirrorCopy owner ${ownerId} has no attributable current evaluated preview.`);
    }
  }
};

/** Compiler errors are retained on Source. Only a producer-attributed extract
 * boundary can be excluded by a placement/layer selection; structural errors
 * never acquire an owner here by parsing diagnostic text. */
const assertOutputCompilerDiagnosticsAreScoped = (
  compiled: LastGoodDslDocument,
  dependencyRoots: ReadonlySet<ElementId>
) => {
  const errors = [...compiled.diagnostics, ...compiled.bindingIssueDiagnostics ?? []].filter(d => d.severity === "error");
  if (!errors.length) return;
  const graph = compiled.typedDependencyGraph;
  if (!graph) throw new OutputPlanError("Output compiler errors cannot be attributed without the canonical dependency graph.");
  const closure = dependencyClosureFor(dependencyRoots, graph);
  for (const error of errors) {
    const owner = error.isolatedExtractPart;
    if (!owner) throw new OutputPlanError(`Output compilation failed: ${error.message}`);
    const statement = compiled.statements[owner.statementIndex];
    if (compiled.statementMap.statementIdByStatementIndex?.get(owner.statementIndex) !== owner.sourceStatementId || statement?.kind !== "element" || !statement.extractPart) {
      throw new OutputPlanError("Output compiler error has unresolved extract-part ownership.");
    }
    const ownerIds = new Set<ElementId>();
    const direct = compiled.statementMap.elementIdByStatementIndex.get(owner.statementIndex);
    if (direct) ownerIds.add(direct);
    for (const [id, origin] of compiled.moduleMaterialization?.originByRuntimeElementId ?? []) {
      if (origin.sourceStatementId === owner.sourceStatementId &&
          (owner.sourceDocumentId === undefined || origin.sourceDocumentId === owner.sourceDocumentId)) ownerIds.add(id);
    }
    if (!ownerIds.size && !compiled.moduleSemanticAnalysis?.geometryValuesByStatementId.get(owner.sourceStatementId)?.ownerModuleDefinitionStatementId) {
      throw new OutputPlanError("Output compiler error has no trustworthy runtime owner.");
    }
    if ([...ownerIds].some(id => closure.has(`element:${id}`))) throw new OutputPlanError(`Output compilation failed: ${error.message}`);
  }
};

const assertOutputEvaluationErrorsAreScoped = (
  compiledDocument: LastGoodDslDocument,
  evaluation: EvaluationResult,
  dependencyRoots: ReadonlySet<ElementId>
) => {
  const geometryValueErrors = evaluation.geometryValueErrors ?? [];
  if (!evaluation.errors.length && !geometryValueErrors.length) return;
  const graph = compiledDocument.typedDependencyGraph;
  if (!graph) throw new OutputPlanError("Output evaluation errors cannot be attributed without the canonical dependency graph.");
  const closure = dependencyClosureFor(dependencyRoots, graph);
  const generatedRows = runtimeTemplateIdsByGeneratedId(evaluation.forGroupGeneratedRows);
  const elementsById = new Map(compiledDocument.document.elements.map((element) => [element.id, element]));
  const dependencyGraphElementIds = new Set(graph.evaluationOrder);
  for (const error of evaluation.errors) {
    const ownerId = runtimeErrorTemplateOwner(error, generatedRows);
    const owner = ownerId ? elementsById.get(ownerId) : undefined;
    const invalidGeneratedOwner = error.generatedTemplateElementId !== undefined &&
      (elementsById.has(error.elementId) || !owner || (owner.type !== "group" && owner.type !== "conditionalGroup" && owner.type !== "forGroup"));
    if (!ownerId || !owner || invalidGeneratedOwner || !dependencyGraphElementIds.has(ownerId)) {
      throw new OutputPlanError(`Output evaluation error has unresolved owner ${error.elementId}: ${error.message}`);
    }
    if (closure.has(`element:${ownerId}`)) throw new OutputPlanError(`Output evaluation failed: ${error.message}`);
  }
  const knownGeometryValues = new Set((compiledDocument.geometryValueProgram ?? []).map((entry) =>
    geometryValueOccurrenceKey(entry.occurrence)
  ));
  for (const error of geometryValueErrors) {
    const occurrenceKey = geometryValueOccurrenceKey(error.occurrence);
    if (!knownGeometryValues.has(occurrenceKey) && !graph.edges.some((edge) =>
      edge.from.kind === "geometry-value" && edge.from.id === occurrenceKey ||
      edge.to.kind === "geometry-value" && edge.to.id === occurrenceKey
    )) {
      throw new OutputPlanError(`Output evaluation error has unresolved geometry-value owner: ${error.message}`);
    }
    if (closure.has(`geometry-value:${occurrenceKey}`)) throw new OutputPlanError(`Output evaluation failed: ${error.message}`);
  }
};

const statementIndexById = (compiledDocument: LastGoodDslDocument) => new Map([
  ...Array.from(compiledDocument.statementMap.statementIdByStatementIndex ?? new Map<number, string>(), ([index, id]) => [id, index] as const),
  ...Array.from(compiledDocument.layoutIdsByStatementIndex ?? new Map<number, string>(), ([index, id]) => [id, index] as const),
  ...Array.from(compiledDocument.outputIdsByStatementIndex ?? new Map<number, string>(), ([index, id]) => [id, index] as const)
]);

const scalarError = (message: string): ScalarEvaluation => ({ status: "error", type: { kind: "number" }, issueCode: message });

type GeneratedOutputInspectionContext = {
  proofs: NonNullable<ReturnType<typeof currentOutputNumericInspection>>["generatedByNode"];
  elements: ReadonlyMap<string,CadElement>;
  observations: Map<Parameters<typeof evaluateTypedExpression>[0],OutputGeneratedPropertyObservation>;
  remainingRows:number;
};

/** One typed producer for normal output planning and explicit Source inspection. */
const evaluateTypedOutputNumeric = (
  root: Parameters<typeof evaluateTypedExpression>[0],
  compiledDocument: LastGoodDslDocument, evaluation: EvaluationResult,
  observer?: Pick<ScalarInspectionFrame, "observe"|"geometryPropertyLookup">,
  generatedInspection?:GeneratedOutputInspectionContext
): ScalarEvaluation => {
  // Ordinary output retains its existing geometry context. The explicit
  // direct-property lane needs only published geometry; do not enumerate
  // all elements just to observe one selected arithmetic expression.
  let elementsById = observer ? undefined : new Map(compiledDocument.document.elements.map(element => [element.id, element]));
  const elementMap = () => elementsById ??= new Map(compiledDocument.document.elements.map(element => [element.id, element]));
  const geometryFor = (elements?:ReadonlyMap<string,CadElement>) => ({
    computedGeometry: evaluation.computedGeometry,
    baseTransformationGeometry: evaluation.preMutationGeometry,
    transformationStageGeometry: evaluation.transformationStageGeometry,
    elementsById: elements ?? elementMap(),
    forGroupGeneratedRows: evaluation.forGroupGeneratedRows,
    activities: new Map()
  });
  const geometry = observer ? undefined : geometryFor();
  const environment: ScalarEvaluationEnvironment = {
    ...(observer ? {onExpressionEvaluated:observer.observe} : {}),
    lookupBinding: (bindingId) => evaluation.computedScalarBindings?.get(bindingId) ?? scalarError(`missing scalar binding ${bindingId}`),
    lookupGeometryProperty: (reference) => {
      const resolveIndex = (index: Parameters<typeof evaluateTypedExpression>[0]) =>
        evaluateTypedExpression(index, environment);
      const templateId = reference.forGroupOccurrenceTemplateElementId;
      if(templateId&&observer){
        const proof=generatedInspection?.proofs.get(reference);
        if(!proof||!generatedInspection||generatedInspection.observations.has(reference)||proof.loop.type!=="forGroup"||
          reference.property!==proof.property||reference.forGroupOccurrencePointKey!==proof.endpoint?.pointKey)return scalarError("generated output property is unavailable");
        const seen=new Set<string>(),owned=new Set<string>();
        let selected:{row:ForGroupGeneratedRow;ordinal:number}|undefined;
        const lookup:SelectedGeneratedPropertyRead={
          rosterRow:(row,ordinal)=>{
            if(--generatedInspection.remainingRows<0)return false;
            if(seen.has(row.generatedElementId)&&(ordinal!==undefined||owned.has(row.generatedElementId)))return false;
            seen.add(row.generatedElementId);
            if(ordinal===undefined)return true;
            owned.add(row.generatedElementId);
            return row.templateElementId===proof.template.id&&row.forGroupId===proof.loop.id&&row.iterationIndex===ordinal&&
              row.occurrencePath?.length===1&&row.occurrencePath[0]?.templateForGroupId===proof.loop.id&&row.occurrencePath[0]?.iterationIndex===ordinal&&
              row.generatedElementId===forGroupGeneratedElementId({forGroupId:proof.loop.id,templateElementId:proof.template.id,iterationIndex:ordinal})&&
              row.elementType===proof.template.type&&proof.loop.type==="forGroup"&&row.variableName===(proof.loop.variableName.trim()||"i")&&Number.isFinite(row.variableValue)&&
              row.elementName===elementDisplayName({...proof.template,id:row.generatedElementId,
                name:`[${forGroupIterationLabel(row.variableName,row.variableValue)}] ${proof.template.name}`});
          },
          selected:(row,ordinal)=>{
            if(selected)return false;
            selected={row,ordinal};return true;
          },
          published:(row,computed,value)=>{
            if(!selected||selected.row!==row||reference.property!==proof.property||reference.forGroupOccurrencePointKey!==proof.endpoint?.pointKey||
              computed.elementId!==row.generatedElementId||computed.name!==row.elementName||
              evaluation.effectiveEnabledElementIds?.has(row.generatedElementId)===false)return false;
            const source=proof.materializedSource;
            if(source){
              const publication=source.kind==="geometryValue"
                ? evaluation.computedGeometryValues?.get(geometryValueOccurrenceKey(source.occurrence)) : undefined;
              const drawable=source.kind==="drawable"?runtimeDrawableAtStage(evaluation,source.elementId,["final"]):null;
              if(source.kind==="geometryValue"&&(!publication?.occurrence||publication.occurrence.sourceStatementId!==source.occurrence.sourceStatementId||
                !Array.isArray(publication.occurrence.instancePath)||publication.occurrence.instancePath.length!==0||publication.occurrence.mappedMemberIndex!==undefined||publication.occurrence.runtimeGeneration!==undefined)||
                source.kind==="drawable"&&(!drawable||drawable.name!==source.name||evaluation.effectiveEnabledElementIds?.has(source.elementId)===false))return false;
              const kind=publication?.value?.kind??drawable?.kind;
              const base=runtimeDrawableAtStage(evaluation,row.generatedElementId,["base"]);
              if(!kind||!source.allowedKinds.includes(kind)||!base||base.name!==row.elementName||base.kind!==kind||computed.kind!==kind)return false;
            }else if(computed.kind!==proof.computedKind)return false;
            generatedInspection.observations.set(reference,{node:proof.node,index:proof.index,templateId:proof.template.id,
              loopId:proof.loop.id,generatedId:row.generatedElementId,ordinal:selected.ordinal,value,property:reference.property,pointKey:proof.endpoint?.pointKey,...(source?{sourceKey:source.sourceKey,sourceKind:computed.kind}:{})});
            return true;
          }
        };
        return observer.geometryPropertyLookup?.(reference,observeIndex=>resolveDocumentGeometryProperty(
          geometryFor(generatedInspection.elements),reference,Number.POSITIVE_INFINITY,undefined,
          index=>index===proof.index?evaluateTypedExpression(index,{...environment,onExpressionEvaluated:observeIndex}):scalarError("generated index is unavailable"),
          undefined,undefined,"ordered-read",lookup))??scalarError("generated output observation is unavailable");
      }
      const field = reference.property === "style.width" ? "widthPx" :
        reference.property === "style.fillOpacity" ? "fillOpacity" : undefined;
      if (field && reference.type?.kind === "number" && reference.targetSourceOrder !== null) {
        // The evaluation has already applied the Style cascade. Numeric
        // output inputs read that exact published drawable, not its shape.
        const id = templateId
          ? generatedOccurrenceRowFor(geometry ?? geometryFor(), templateId, reference.forGroupOccurrenceIndex ?? null,
            Number.POSITIVE_INFINITY, resolveIndex)?.generatedElementId
          : reference.elementId;
        const result = id && evaluation.computedGeometry.has(id) && evaluation.effectiveEnabledElementIds?.has(id) !== false
          ? effectiveDrawingModifierResolutionsFromResult(evaluation).get(id)?.[field].value
          : undefined;
        return typeof result === "number" && Number.isFinite(result)
          ? {status: "ok", type: {kind: "number"}, value: {kind: "number", value: result}}
          : scalarError("effective Style property is unavailable");
      }
      if (templateId) {
        return resolveDocumentGeometryProperty(geometry ?? geometryFor(), reference, Number.POSITIVE_INFINITY, undefined, resolveIndex);
      }
      if (!reference.elementId || reference.targetSourceOrder === null) return scalarError("geometry property is unavailable");
      const result = computedReferencePathValue(evaluation.computedGeometry.get(reference.elementId), reference.property);
      return typeof result === "number" && Number.isFinite(result)
        ? { status: "ok", type: { kind: "number" }, value: { kind: "number", value: result } }
        : scalarError("geometry property is unavailable");
    },
    lookupGeometryTarget: (target) => {
      const geometry = evaluation.computedGeometry.get(target.statementId);
      if (!geometry) return undefined;
      if (!target.pointKey) return geometry;
      return resolveDerivedPoint(
        geometry,
        target.pointKey,
        elementMap()
      ) ?? undefined;
    }
  };
  return evaluateTypedExpression(root, environment);
};

/** The caller supplies the exact current canonical evaluation. This function
 * neither evaluates the document nor constructs an output plan. */
export const evaluateOutputNumericInspection = (
  compiledDocument: LastGoodDslDocument, target: DslOutputNumericEvaluationResultTarget,
  evaluation: EvaluationResult
) => {
  const slot = currentOutputNumericInspection(compiledDocument,target);
  if (!slot || evaluation.errors.length || evaluation.geometryValueErrors?.length) return undefined;
  if(slot.generated.length&&evaluation.evaluationLimitIndex!==compiledDocument.document.elements.length)return undefined;
  const generatedInspection:GeneratedOutputInspectionContext|undefined=slot.generated.length?{
    proofs:slot.generatedByNode,elements:new Map(slot.generated.flatMap(proof=>[[proof.template.id,proof.template],[proof.loop.id,proof.loop]] as const)),
    observations:new Map(),remainingRows:20000
  }:undefined;
  const selector = target.selector;
  const capture = createScalarInspectionCapture(selector, {
    get: id => {
      const location = compiledDocument.statementMap.byElementId.get(id);
      const element = location && compiledDocument.sourceElementsByStatementIndex.get(location.statementIndex);
      return element?.id === id ? element : undefined;
    }
  });
  if (!capture.beginOutputAttempt?.(selector.statementIndex,selector.statementId)) return undefined;
  const frame = capture.frame({statementIndex:selector.statementIndex,statementId:selector.statementId,
    parameterKey:selector.parameterKey,...(generatedInspection?{generatedProperties:new Set(slot.generatedByNode.keys())}:{})},slot.root);
  if (!frame) return undefined;
  const scalar = evaluateTypedOutputNumeric(slot.root,compiledDocument,evaluation,frame,generatedInspection);
  capture.accept(frame,scalar.status === "ok" && scalar.type.kind === "number" &&
    scalar.value.kind === "number" && Number.isFinite(scalar.value.value));
  const result=capture.result(scalar);
  return generatedInspection&&result?attestOutputGeneratedInspection(target,result,generatedInspection.observations):result;
};

const resolveNumeric = ({
  value,
  occurrence,
  compiledDocument,
  evaluation
}: {
  value: NumericValue;
  occurrence: string;
  compiledDocument: LastGoodDslDocument;
  evaluation: EvaluationResult;
}): number => {
  if (typeof value === "number") return finite(value, occurrence);
  const binding = compiledDocument.numericBindings?.get(occurrence);
  if (binding?.typedExpression) {
    const scalar = evaluateTypedOutputNumeric(binding.typedExpression, compiledDocument, evaluation);
    if (scalar.status !== "ok" || scalar.value.kind !== "number") throw new OutputPlanError(`Cannot resolve ${occurrence}.`);
    return finite(scalar.value.value, occurrence);
  }
  let expression = value.expression;
  for (const reference of [...(binding?.references ?? [])].reverse()) {
    const scalar = evaluation.computedScalarBindings?.get(reference.bindingId);
    if (!scalar || scalar.status !== "ok" || scalar.value.kind !== "number") throw new OutputPlanError(`Cannot resolve ${occurrence}.`);
    const literal = finite(scalar.value.value, reference.bindingId).toString();
    if (reference.expressionStart === null || expression.slice(reference.expressionStart, reference.expressionEnd) !== reference.name) {
      throw new OutputPlanError(`Cannot map compiled numeric binding ${occurrence}.`);
    }
    expression = `${expression.slice(0, reference.expressionStart)}${literal}${expression.slice(reference.expressionEnd)}`;
  }
  const result = evaluateNumericValue({
    value: { kind: "expression", expression },
    computedGeometry: evaluation.computedGeometry,
    elementsById: new Map(compiledDocument.document.elements.map((element) => [element.id, element])),
    elements: compiledDocument.document.elements
  });
  if (result.value === undefined) throw new OutputPlanError(`Cannot resolve ${occurrence}: ${result.error?.message ?? "invalid numeric value"}`);
  return finite(result.value, occurrence);
};

const outputSourceIndex = (compiledDocument: LastGoodDslDocument, id: string) => {
  const index = statementIndexById(compiledDocument).get(id);
  if (index === undefined) throw new OutputPlanError(`Output declaration ${id} has no source identity.`);
  return index;
};

const resolvedPlacement = (
  placement: LayoutPlacement,
  layout: Layout,
  compiledDocument: LastGoodDslDocument,
  evaluation: EvaluationResult,
  targetElements: readonly CadElement[],
  selectsLayer: (elementId: ElementId, membership: EffectiveDrawableLayer) => boolean,
  membershipFor: (elementId: ElementId) => EffectiveDrawableLayer | undefined,
  selection:PlacementSelection
): OutputPlacementPlan => {
  const sourceOrder = outputSourceIndex(compiledDocument, placement.id);
  const scaleSourceOrder = placement.scale === undefined ? outputSourceIndex(compiledDocument, layout.id) : sourceOrder;
  const scale = resolveNumeric({ value: placement.scale ?? layout.scale, occurrence: propertyBindingOccurrenceKey(scaleSourceOrder, "scale"), compiledDocument, evaluation });
  const at = {
    x: resolveNumeric({ value: placement.at.x, occurrence: propertyBindingOccurrenceKey(sourceOrder, "at:x"), compiledDocument, evaluation }),
    y: resolveNumeric({ value: placement.at.y, occurrence: propertyBindingOccurrenceKey(sourceOrder, "at:y"), compiledDocument, evaluation })
  };
  const resolvedAngleDeg = resolveNumeric({ value: placement.angleDeg, occurrence: propertyBindingOccurrenceKey(sourceOrder, "angle"), compiledDocument, evaluation });
  finitePositive(scale, `placement ${placement.id} scale`);
  const angleDeg = normalizeAngle(finite(resolvedAngleDeg, `placement ${placement.id} angle`));
  const origin = placement.origin.kind === "localOrigin"
    ? { x: 0, y: 0 }
    : (() => {
        const point = evaluation.computedGeometry.get(placement.origin.pointId);
        if (!point || point.kind !== "point") throw new OutputPlanError(`Placement ${placement.id} origin is unavailable.`);
        return pointOf(point);
      })();
  const drawables = selectionDrawables(compiledDocument, evaluation, targetElements, selectsLayer, membershipFor,
    selection, { id: placement.id, mirror: placement.mirror }, origin, at, scale, angleDeg);
  return { id: placement.id, ...(placement.geometrySetTarget?{geometrySetTarget:placement.geometrySetTarget}:{groupId:placement.groupId}), origin, at, scale, angleDeg, mirror: placement.mirror, drawables };
};

function selectionDrawables(
  compiledDocument: LastGoodDslDocument, evaluation: EvaluationResult, targetElements: readonly CadElement[],
  selectsLayer: (elementId: ElementId, membership: EffectiveDrawableLayer) => boolean,
  membershipFor: (elementId: ElementId) => EffectiveDrawableLayer | undefined,
  selection: PlacementSelection, placement: { id: string; mirror: boolean | "both" },
  origin: OutputPoint, at: OutputPoint, scale: number, angleDeg: number
) {
  const targetIds=selection.templateIds;
  const occurrences=selection.geometrySet?selectGeometrySetOccurrences(selection.geometrySet,evaluation):undefined;
  if(occurrences?.status==="invalid")throw new OutputPlanError(`Placement ${placement.id} has unresolved concrete Group occurrences.`);
  const occurrenceOrder=occurrences?.status==="ready"?new Map(occurrences.members.map((member,index)=>[member.elementId,[index] as AuthoredDrawingOrder])):undefined;
  const templateByGeneratedId = runtimeTemplateIdsByGeneratedId(evaluation.forGroupGeneratedRows);
  const sourceElementsById = new Map(targetElements.map((element) => [element.id, element]));
  const drawingOrderById = occurrenceOrder??authoredDrawingOrderById(targetElements, evaluation.forGroupGeneratedRows ?? []);
  const orderedItems: Array<
    | { kind: "geometry"; order: AuthoredDrawingOrder; geometry: ComputedGeometry }
    | { kind: "mirrorCopy"; order: AuthoredDrawingOrder; ownerId: ElementId; ownerSourceId: ElementId; preview: MirrorCopyPreview }
  > = [...evaluation.computedGeometry.values()].filter(geometry=>!evaluation.calculationOnlyElementIds?.has(geometry.elementId)&&(!occurrenceOrder||occurrenceOrder.has(geometry.elementId))).map((geometry) => ({
    kind: "geometry",
    order: drawingOrderById.get(geometry.elementId) ?? [Infinity],
    geometry
  }));
  for (const [ownerId, preview] of evaluation.mirrorCopyPreviews ?? []) {
    const ownerSourceId = templateByGeneratedId.get(ownerId) ?? ownerId;
    if (evaluation.calculationOnlyElementIds?.has(ownerId)||!targetIds.has(ownerSourceId)||(occurrenceOrder&&!occurrenceOrder.has(ownerId))) continue;
    const order = drawingOrderById.get(ownerId);
    if (!order) throw new OutputPlanError(`MirrorCopy owner ${ownerId} has unresolved drawing-order provenance.`);
    orderedItems.push({ kind: "mirrorCopy", order, ownerId, ownerSourceId, preview });
  }
  orderedItems.sort((left, right) => compareAuthoredDrawingOrder(left.order, right.order));
  const eligibleItems: Array<
    | { kind: "geometry"; geometry: ComputedGeometry; name: string; stroke: OutputStroke; fill: OutputFill | undefined; background?: DrawingModifierBackground }
    | { kind: "mirrorCopy"; ownerId: ElementId; name: string; stroke: OutputStroke; fill?: OutputFill; segments: OutputPathSegment[] }
  > = [];
  for (const item of orderedItems) {
    if (item.kind === "mirrorCopy") {
      const { ownerId, ownerSourceId, preview } = item;
      if (!evaluation.effectiveVisibleElementIds?.has(ownerId)) continue;
      const membership = membershipFor(ownerId);
      if (!membership) throw new OutputPlanError(`MirrorCopy owner ${ownerId} has unresolved source layer membership.`);
      if (!hasKnownSourceLayerIdentity(compiledDocument, membership.layerIdentity)) {
        throw new OutputPlanError(`MirrorCopy owner ${ownerId} has unresolved source layer ownership.`);
      }
      if (!selectsLayer(ownerId, membership)) continue;
      const name = sourceElementsById.get(ownerSourceId)?.name ?? ownerId;
      for (const group of preview.groups) {
        if (group.segments.length === 0) continue;
        if (group.sourceElementId !== undefined) {
          if (!sourceElementsById.has(group.sourceElementId) && !templateByGeneratedId.has(group.sourceElementId)) {
            throw new OutputPlanError(`MirrorCopy owner ${ownerId} has unresolved source group ownership ${group.sourceElementId}.`);
          }
          if (!evaluation.effectiveVisibleElementIds?.has(group.sourceElementId)) continue;
        }
        const segments = offsetSegments(group);
        if (!segments.length) continue;
        if (!group.stroke || typeof group.closed !== "boolean" || group.fill === undefined || (!group.closed && group.fill)) {
          throw new OutputPlanError(`MirrorCopy owner ${ownerId} has incomplete group paint or closure data.`);
        }
        const fill = group.fill ? resolvedFillForOutput(ownerId, group.fill.color, group.fill.opacity) : undefined;
        eligibleItems.push({
          kind: "mirrorCopy", ownerId, name, segments,
          stroke: resolvedStrokeForOutput(ownerId, group.stroke),
          ...(fill ? { fill } : {})
        });
      }
      continue;
    }
    const geometry = item.geometry;
    const sourceId = templateByGeneratedId.get(geometry.elementId) ?? geometry.elementId;
    if (!targetIds.has(sourceId)) continue;
    if (!evaluation.effectiveVisibleElementIds?.has(geometry.elementId)) continue;
    if (geometry.kind !== "line" && geometry.kind !== "arcLine" && geometry.kind !== "bezierCurve" && geometry.kind !== "offsetLine" && geometry.kind !== "joinedPath" && geometry.kind !== "polyline" && geometry.kind !== "text") continue;
    const sourceElement = sourceElementsById.get(sourceId);
    const membership = membershipFor(sourceId);
    if (!membership) throw new OutputPlanError(`Drawable ${sourceId} has unresolved source layer membership.`);
    if (!hasKnownSourceLayerIdentity(compiledDocument, membership.layerIdentity)) {
      throw new OutputPlanError(`Drawable ${sourceId} has unresolved source layer ownership.`);
    }
    if (!selectsLayer(sourceId, membership)) continue;
    const name = sourceElement?.name ?? geometry.name;
    eligibleItems.push({
      kind: "geometry",
      geometry,
      name,
      stroke: strokeFor(geometry.elementId, evaluation),
      fill: fillFor(geometry, geometry.elementId, evaluation),
      ...(geometry.kind === "text" ? {
        background: effectiveDrawingModifierResolutionsFromResult(evaluation).get(geometry.elementId)?.background?.value
      } : {})
    });
  }

  const drawablesForSide = (mirror: boolean, omitText: boolean): OutputDrawable[] => {
    const side: OutputDrawable[] = [];
    for (const item of eligibleItems) {
      if (item.kind === "mirrorCopy") {
        const segments = item.segments.map((segment) => transformSegment(segment, origin, at, scale, angleDeg, mirror));
        side.push({
          kind: "joinedPath", elementId: item.ownerId, name: item.name, segments, stroke: { ...item.stroke },
          ...(item.fill ? { fill: { ...item.fill } } : {})
        });
        continue;
      }
      if (omitText && item.geometry.kind === "text") continue;
      side.push(...outputGeometryFor(
        item.geometry,
        item.geometry.elementId,
        item.name,
        item.stroke,
        item.fill,
        item.background,
        { origin, at, scale, angleDeg, mirror },
        evaluation.labelPresentation
      ));
    }
    return side;
  };
  return placementSides(placement.mirror, drawablesForSide);
}

const labelForIndex = (index: number) => {
  let value = index;
  let label = "";
  while (value >= 0) {
    label = String.fromCharCode(65 + (value % 26)) + label;
    value = Math.floor(value / 26) - 1;
  }
  return label;
};

const labelLayout = ({
  text,
  axis,
  center,
  overlapMm,
  paperWidthMm,
  paperHeightMm,
  nativeFixedCell
}: {
  text: string;
  nativeFixedCell?: boolean;
  axis: OutputGuide["axis"];
  center: OutputPoint;
  overlapMm: number;
  paperWidthMm: number;
  paperHeightMm: number;
}) => {
  const stripWidthMm = axis === "vertical" ? overlapMm : paperWidthMm;
  const stripHeightMm = axis === "vertical" ? paperHeightMm : overlapMm;
  const rotationDeg = axis === "vertical" ? 90 : 0;
  const nominalFontSizeMm = OUTPUT_TEXT_NOMINAL_FONT_SIZE_MM;
  const lineHeightMm = nominalFontSizeMm * OUTPUT_TEXT_LINE_HEIGHT;
  const receipt = nativeFixedCell ? joiningLabelReceipt(text) : undefined;
  const nominalTextLayout = deterministicTextLayout(text, nominalFontSizeMm, receipt);
  const nominalBounds = textBoundsFor({
    anchor: { x: 0, y: 0 },
    fontSizeMm: nominalFontSizeMm,
    lineWidthsMm: nominalTextLayout.lineWidthsMm,
    lineHeightMm,
    rotationDeg,
    mirrorX: false
  });
  const fitScale = Math.min(
    1,
    nominalBounds.width > 0 ? stripWidthMm / nominalBounds.width : 1,
    nominalBounds.height > 0 ? stripHeightMm / nominalBounds.height : 1
  );
  const fontSizeMm = nominalFontSizeMm * fitScale;
  const textLayout = deterministicTextLayout(text, fontSizeMm, receipt);
  return {
    fontSizeMm,
    rotationDeg,
    center,
    widthMm: textLayout.widthMm,
    advancesMm: textLayout.lineAdvancesMm[0] ?? []
  };
};

/**
 * Geometry is assembled with a small number of IEEE-754 operations (including
 * transforms and extrema evaluation). Ignore at most 64 scaled ULPs when a
 * computed edge lands on a page boundary. At the largest tested 554 mm edge
 * this is under 8e-12 mm, over 100 million times smaller than a real 0.001 mm
 * crossing.
 */
const roundingToleranceMm = (...coordinatesMm: number[]) =>
  64 * Number.EPSILON * Math.max(1, ...coordinatesMm.map(Math.abs));

type PrintGridInput = {
  bounds: OutputBounds;
  nativeFixedCell?: boolean;
  paperWidthMm: number;
  paperHeightMm: number;
  overlapMm: number;
  empty: boolean;
};

const printGridDimensions = ({
  bounds,
  paperWidthMm,
  paperHeightMm,
  overlapMm,
  empty
}: PrintGridInput) => {
  finiteNonNegative(overlapMm, "print overlap");
  const usableWidthMm = paperWidthMm - 2 * overlapMm;
  const usableHeightMm = paperHeightMm - 2 * overlapMm;
  finitePositive(usableWidthMm, "print usable width");
  finitePositive(usableHeightMm, "print usable height");
  const strideXmm = usableWidthMm;
  const strideYmm = usableHeightMm;
  if (empty) return { strideXmm, strideYmm, columns: 0, rows: 0 };
  const columns = Math.max(1, Math.ceil(
    (bounds.maxX - roundingToleranceMm(bounds.maxX, strideXmm)) / strideXmm
  ));
  const rows = Math.max(1, Math.ceil(
    (bounds.maxY - roundingToleranceMm(bounds.maxY, strideYmm)) / strideYmm
  ));
  return { strideXmm, strideYmm, columns, rows };
};

type PrintGridDimensions = ReturnType<typeof printGridDimensions>;

const printPageBuilder = (
  { paperWidthMm, paperHeightMm, overlapMm, nativeFixedCell }: PrintGridInput,
  { columns, rows, strideXmm, strideYmm }: PrintGridDimensions,
  horizontalLabelFor: (index: number) => string
) => {
  const verticalBoundaryCount = Math.max(0, columns - 1);
  const verticalLabelFor = (row: number, boundary: number) => String(row * verticalBoundaryCount + boundary + 1);
  const guideFor = ({
    axis,
    positionMm,
    label,
    center
  }: {
    axis: OutputGuide["axis"];
    positionMm: number;
    label?: string;
    center: OutputPoint;
  }): OutputGuide => ({
    axis,
    positionMm,
    ...(label === undefined ? {} : { label: { text: label, ...labelLayout({ text: label, axis, center, overlapMm, paperWidthMm, paperHeightMm, nativeFixedCell }) } })
  });
  return (index: number, row: number, column: number): OutputPrintPage => {
    const guides: OutputGuide[] = overlapMm > 0 ? [
      guideFor({
        axis: "vertical",
        positionMm: overlapMm,
        label: column > 0 ? verticalLabelFor(row, column - 1) : undefined,
        center: { x: overlapMm / 2, y: paperHeightMm / 2 }
      }),
      guideFor({
        axis: "vertical",
        positionMm: paperWidthMm - overlapMm,
        label: column < columns - 1 ? verticalLabelFor(row, column) : undefined,
        center: { x: paperWidthMm - overlapMm / 2, y: paperHeightMm / 2 }
      }),
      guideFor({
        axis: "horizontal",
        positionMm: overlapMm,
        label: row > 0 ? horizontalLabelFor((row - 1) * columns + column) : undefined,
        center: { x: paperWidthMm / 2, y: overlapMm / 2 }
      }),
      guideFor({
        axis: "horizontal",
        positionMm: paperHeightMm - overlapMm,
        label: row < rows - 1 ? horizontalLabelFor(row * columns + column) : undefined,
        center: { x: paperWidthMm / 2, y: paperHeightMm - overlapMm / 2 }
      })
    ] : [];
    return {
      index,
      column,
      row,
      origin: { x: column * strideXmm - overlapMm, y: row * strideYmm - overlapMm },
      guides
    };
  };
};

const printPages = (input: PrintGridInput) => {
  const dimensions = printGridDimensions(input);
  const { columns, rows } = dimensions;
  if (input.empty) return { ...dimensions, pages: [] as OutputPrintPage[] };
  const pages: OutputPrintPage[] = [];
  // Preserve the legacy eager materialization boundary. The private grid
  // never constructs this array or enumerates the entire page roster.
  const horizontalLabels = Array.from({ length: Math.max(0, columns * Math.max(0, rows - 1)) }, (_, index) => labelForIndex(index));
  const pageFor = printPageBuilder(input, dimensions, index => horizontalLabels[index]);
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      pages.push(pageFor(pages.length, row, column));
    }
  }
  return { ...dimensions, pages };
};

/** Internal physical calculation only. No selected geometry, font licensing,
 * plan identity, materialized payload, or formal output authority. */
export const resolvePrivatePrintGrid = (input: PrintGridInput) => {
  // Copy the numerical settings; a lazy page must not see later mutation.
  const owned = { ...input, bounds: { ...input.bounds } };
  const { bounds, paperWidthMm, paperHeightMm, overlapMm, empty } = owned;
  finitePositive(paperWidthMm, "private print paper width");
  finitePositive(paperHeightMm, "private print paper height");
  if (![bounds.minX, bounds.minY, bounds.maxX, bounds.maxY, bounds.width, bounds.height].every(Number.isFinite) ||
      bounds.minX > bounds.maxX || bounds.minY > bounds.maxY ||
      bounds.width !== bounds.maxX - bounds.minX || bounds.height !== bounds.maxY - bounds.minY ||
      (empty && [bounds.minX, bounds.minY, bounds.maxX, bounds.maxY].some(value => value !== 0))) {
    throw new OutputPlanError("Invalid private print geometry bounds.");
  }
  const dimensions = printGridDimensions(owned);
  const { columns, rows, strideXmm, strideYmm } = dimensions;
  const pageCount = columns * rows;
  if (![columns, rows, pageCount].every(Number.isSafeInteger)) {
    throw new OutputPlanError("Unrepresentable private print page indices.");
  }
  // The existing edge tolerance must not consume an entire stride, and the
  // farthest physical edge and its distinct guide/inset coordinates must
  // remain representable. No policy page-count or millimeter cap.
  if (!empty) {
    for (const [count, stride, extent, paper] of [
      [columns, strideXmm, bounds.maxX, paperWidthMm],
      [rows, strideYmm, bounds.maxY, paperHeightMm]
    ]) {
      const origin = (count - 1) * stride - overlapMm;
      const edge = count * stride + overlapMm;
      const pageEdge = origin + paper;
      const upperGuide = origin + (paper - overlapMm);
      const lowerGuide = origin + overlapMm;
      if (![origin, edge, pageEdge, upperGuide, lowerGuide].every(Number.isFinite) ||
          (extent > stride && roundingToleranceMm(extent, stride) >= stride) ||
          !(edge > origin && upperGuide > lowerGuide) ||
          (count > 1 && !(origin > (count - 2) * stride - overlapMm)) ||
          (overlapMm > 0 && !(lowerGuide > origin && pageEdge > upperGuide && overlapMm / 2 > 0 &&
            overlapMm > Number.EPSILON * Math.max(Math.abs(origin), Math.abs(edge), paper)))) {
        throw new OutputPlanError("Unrepresentable private print physical grid.");
      }
    }
  }
  const pageFor = printPageBuilder(owned, dimensions, labelForIndex);
  return Object.freeze({
    ...dimensions, pageCount,
    pageAt(index: number): OutputPrintPage {
      if (!Number.isSafeInteger(index) || index < 0 || index >= pageCount) {
        throw new OutputPlanError("Invalid private print page index.");
      }
      // Safe integer indices, exact quotient and remainder even near 2^53.
      const column = Number(BigInt(index) % BigInt(columns));
      const row = Number(BigInt(index) / BigInt(columns));
      const page = pageFor(index, row, column);
      for (const guide of page.guides) {
        const label = guide.label;
        if (label && (!(label.fontSizeMm > 0 && label.widthMm > 0) ||
            ![label.fontSizeMm, label.widthMm, label.center.x, label.center.y, ...label.advancesMm].every(Number.isFinite) ||
            label.advancesMm.some(advance => advance <= 0))) {
          throw new OutputPlanError("Unrepresentable private print joining label.");
        }
      }
      return page;
    }
  });
};

const outputLayout = (compiledDocument: LastGoodDslDocument, layoutId: string) => {
  const layout = compiledDocument.document.layouts.find((candidate) => candidate.id === layoutId);
  if (!layout) throw new OutputPlanError(`Layout ${layoutId} was not found.`);
  return layout;
};

/** Resolved physical settings, with no document or export identity. */
export type ResolvedPhysicalOutputSettings = {
  labelFont?: LabelFontIdentity | null;
} & (
  | { kind: "svg"; marginMm: number }
  | {
      kind: "print";
      paper: PrintOutput["paper"];
      orientation: PrintOutput["orientation"];
      paperWidthMm: number;
      paperHeightMm: number;
      overlapMm: number;
    }
);

type ResolvedOutputPlanMetadata = ResolvedPhysicalOutputSettings & {
  generatedTemplateEntries?: readonly (readonly [ElementId, ElementId])[];
  outputId: string;
  outputName: string;
  layoutId: string;
};

type ResolvedPhysicalOutput = Pick<OutputPlan, "drawables" | "empty" | "renderedBounds" | "bounds" | "rustPayload" | "svg" | "print">;

// Shared physical extents; strict mode is only used by the private
// geometry-only projection. Legacy text and physical behavior are unchanged.
const resolvedPhysicalBounds = (drawables: OutputDrawable[],strictGeometry?: true) => {
  const empty = drawables.length === 0;
  let renderedBounds = empty
    ? { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 }
    : emptyBounds();
  let geometryBounds = empty
    ? { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 }
    : emptyBounds();
  for (const drawable of drawables) {
    const bounds = drawableBoundsParts(drawable, strictGeometry);
    renderedBounds = mergeBounds(renderedBounds, bounds.renderedBounds);
    geometryBounds = mergeBounds(geometryBounds, bounds.geometryBounds);
    if (strictGeometry) {
      representableBounds(renderedBounds, "rendered union");
      representableBounds(geometryBounds, "geometry union");
    }
  }
  if (!Number.isFinite(renderedBounds.minX) || !Number.isFinite(renderedBounds.minY)) {
    throw new OutputPlanError("Output has invalid rendered bounds.");
  }

  return {empty,renderedBounds,geometryBounds};
};

const physicalPrintWarning = (renderedBounds: OutputBounds, empty: boolean,
  tiling: PrintGridDimensions, overlapMm: number) => {
  const physicalPaperBounds={
    minX:-overlapMm,minY:-overlapMm,
    maxX:tiling.columns*tiling.strideXmm+overlapMm,maxY:tiling.rows*tiling.strideYmm+overlapMm
  };
  return !empty&&(
    renderedBounds.minX<physicalPaperBounds.minX-roundingToleranceMm(renderedBounds.minX,physicalPaperBounds.minX)||
    renderedBounds.minY<physicalPaperBounds.minY-roundingToleranceMm(renderedBounds.minY,physicalPaperBounds.minY)||
    renderedBounds.maxX>physicalPaperBounds.maxX+roundingToleranceMm(renderedBounds.maxX,physicalPaperBounds.maxX)||
    renderedBounds.maxY>physicalPaperBounds.maxY+roundingToleranceMm(renderedBounds.maxY,physicalPaperBounds.maxY)
  )?{kind:"physical-paper-overflow" as const}:null;
};

/** Strict geometry-only private print calculation. No legacy page payload,
 * font grant, authored output identity or materialized page roster. */
export const resolvePrivatePhysicalPrint = (settings: Pick<Extract<ResolvedPhysicalOutputSettings,{kind:"print"}>,"paper"|"orientation"|"overlapMm">,
  drawables: OutputDrawable[]) => {
  if(drawables.some(drawable=>drawable.kind==="text"))throw new OutputPlanError("Private print requires geometry-only drawing.");
  const dimensions=printPaperDimensions(settings.paper,settings.orientation);
  if(!dimensions)throw new OutputPlanError("Invalid private print paper.");
  const {empty,renderedBounds,geometryBounds}=resolvedPhysicalBounds(drawables,true);
  const grid=resolvePrivatePrintGrid({bounds:geometryBounds,...dimensions,overlapMm:settings.overlapMm,empty});
  return {empty,bounds:renderedBounds,renderedBounds,geometryBounds,print:{
    ...settings,...dimensions,grid,warning:physicalPrintWarning(renderedBounds,empty,grid,settings.overlapMm)
  }};
};

/** Calculate physical extents from already-resolved and placed drawables.
 * This is a geometry calculation, not an accepted plan or export permit.
 * Callers own complete selection, geometry, paint and settings validation. */
export const resolvePhysicalOutput = (
  metadata: ResolvedPhysicalOutputSettings,
  drawables: OutputDrawable[],
  representableSvg?: true
): ResolvedPhysicalOutput => {
  // Explicit private geometry-only SVG preflight, not a legacy behavior
  // change or a new print/font admission path.
  if (representableSvg && (metadata.kind !== "svg" || drawables.some(d => d.kind === "text"))) {
    throw new OutputPlanError("Strict physical representability requires geometry-only SVG.");
  }
  const {empty,renderedBounds:initialRenderedBounds,geometryBounds}=resolvedPhysicalBounds(drawables,representableSvg);
  let renderedBounds=initialRenderedBounds;

  if (metadata.kind === "svg") {
    for (const drawable of drawables) {
      if (drawable.kind !== "text") continue;
      const protection = svgLabelProtectionBounds(drawable, Boolean(metadata.labelFont));
      if (Number.isFinite(protection.minX)) renderedBounds = mergeBounds(renderedBounds, protection);
    }
    const marginMm = finiteNonNegative(metadata.marginMm, "svg margin");
    const bounds = empty ? renderedBounds : representableSvg
      ? representableExpansion(renderedBounds, marginMm, "margin")
      : expandBounds(renderedBounds, marginMm);
    const rustPayload: RustSvgOutputPayload = {
      version: 1,
      kind: "svg",
      ...(metadata.labelFont && drawables.some(d => d.kind === "text") ? { labelFont: metadata.labelFont } : {}),
      bounds: renderedBounds,
      widthMm: bounds.width,
      heightMm: bounds.height,
      contentOrigin: { x: bounds.minX, y: bounds.minY },
      drawables
    };
    return {
      drawables,
      empty,
      renderedBounds,
      bounds,
      rustPayload,
      svg: {
        widthMm: bounds.width,
        heightMm: bounds.height,
        viewBox: { x: 0, y: 0, width: bounds.width, height: bounds.height }
      }
    };
  }

  const tiling = printPages({
    bounds: geometryBounds,
    paperWidthMm: metadata.paperWidthMm,
    paperHeightMm: metadata.paperHeightMm,
    overlapMm: metadata.overlapMm,
    empty,
    nativeFixedCell: Boolean(metadata.labelFont)
  });
  const hasOutputText = drawables.some(d => d.kind === "text") || tiling.pages.some(p => p.guides.some(g => g.label));
  if (hasOutputText && metadata.labelFont === null) throw new OutputPlanError("No installed, licensed local label font for this output.");
  const rustPayload: RustPrintOutputPayload = {
    version: 1,
    kind: "print",
    ...(metadata.labelFont && hasOutputText ? { labelFont: metadata.labelFont } : {}),
    bounds: renderedBounds,
    drawables,
    paper: { widthMm: metadata.paperWidthMm, heightMm: metadata.paperHeightMm },
    overlapMm: metadata.overlapMm,
    stride: { x: tiling.strideXmm, y: tiling.strideYmm },
    pages: tiling.pages
  };
  return {
    drawables,
    empty,
    renderedBounds,
    bounds: renderedBounds,
    rustPayload,
    print: {
      paper: metadata.paper,
      orientation: metadata.orientation,
      paperWidthMm: metadata.paperWidthMm,
      paperHeightMm: metadata.paperHeightMm,
      overlapMm: metadata.overlapMm,
      ...tiling,
      warning: physicalPrintWarning(renderedBounds,empty,tiling,metadata.overlapMm)
    }
  };
};

/** Preserve the legacy identity and placement roster around the shared calculation. */
const outputPlanFromResolvedPlacements = (
  metadata: ResolvedOutputPlanMetadata,
  placements: readonly OutputPlacementPlan[]
): OutputPlan => ({
  ...metadata,
  placements: [...placements],
  ...resolvePhysicalOutput(metadata, placements.flatMap((placement) => placement.drawables))
});

/** Reuses the canonical physical-output bounds, SVG-margin, and page planners. */
export const rebuildOutputPlanFromResolvedPlacements = (
  acceptedPlan: OutputPlan,
  placements: readonly OutputPlacementPlan[]
): OutputPlan => {
  if (acceptedPlan.rustPayload.kind !== acceptedPlan.kind) {
    throw new OutputPlanError("Accepted output plan payload kind is inconsistent.");
  }
  if (acceptedPlan.kind === "svg") {
    const marginMm = acceptedPlan.marginMm;
    if (marginMm === undefined || !Number.isFinite(marginMm) || marginMm < 0) {
      throw new OutputPlanError("Accepted SVG output plan has invalid margin metadata.");
    }
    return outputPlanFromResolvedPlacements({
      kind: "svg",
      ...(acceptedPlan.labelFont !== undefined ? { labelFont: acceptedPlan.labelFont } : {}),
      ...(acceptedPlan.generatedTemplateEntries ? { generatedTemplateEntries: acceptedPlan.generatedTemplateEntries } : {}),
      outputId: acceptedPlan.outputId,
      outputName: acceptedPlan.outputName,
      layoutId: acceptedPlan.layoutId,
      marginMm
    }, placements);
  }

  const print = acceptedPlan.print;
  if (!print) throw new OutputPlanError("Accepted print output plan has no paper metadata.");
  return outputPlanFromResolvedPlacements({
    kind: "print",
    ...(acceptedPlan.labelFont !== undefined ? { labelFont: acceptedPlan.labelFont } : {}),
    ...(acceptedPlan.generatedTemplateEntries ? { generatedTemplateEntries: acceptedPlan.generatedTemplateEntries } : {}),
    outputId: acceptedPlan.outputId,
    outputName: acceptedPlan.outputName,
    layoutId: acceptedPlan.layoutId,
    paper: print.paper,
    orientation: print.orientation,
    paperWidthMm: print.paperWidthMm,
    paperHeightMm: print.paperHeightMm,
    overlapMm: print.overlapMm
  }, placements);
};

function outputLayers(compiledDocument: LastGoodDslDocument, evaluation: EvaluationResult, elementsById: ReadonlyMap<ElementId,CadElement>) {
  const { assignmentByElementId, unmappedModuleDrawableIds } = compiledLayerAssignments(compiledDocument, elementsById);
  const generatedTemplateById = runtimeTemplateIdsByGeneratedId(evaluation.forGroupGeneratedRows);
  const effectiveLayerByElementId = projectEffectiveDrawableLayers({
    elements: compiledDocument.document.elements,
    assignmentByElementId,
    generatedTemplateById,calculationOnlyElementIds:evaluation.calculationOnlyElementIds
  });
  const membershipFor = (elementId: ElementId) => unmappedModuleDrawableIds.has(elementId)
    ? undefined
    : effectiveLayerByElementId.get(elementId);
  return { membershipFor, generatedTemplateById };
}

/** Use the same concrete Group members, visibility, effective layers, mirror
 * copies, drawing order and style resolution as a unit-scale placement. */
export function artworkDrawables(
  compiled: LastGoodDslDocument, evaluation: EvaluationResult, owner: { statementId: string; statementIndex: number },
  selects: (membership: EffectiveDrawableLayer) => boolean, mirrored: boolean
) {
  const elements = compiled.document.elements;
  const byId = validateElementOwnership(elements);
  const { membershipFor } = outputLayers(compiled, evaluation, byId);
  const selection = sewingArtworkTemplates(compiled, owner);
  if (!selection) throw new OutputPlanError("模様には図形集合またはインスタンスを指定してください。");
  const zero = { x: 0, y: 0 };
  return selectionDrawables(compiled, evaluation, elements, (_, layer) => selects(layer), membershipFor,
    selection, { id: owner.statementId, mirror: mirrored }, zero, zero, 1, 0);
}

export const buildOutputPlan = ({
  compiledDocument,
  output,
  evaluation
}: {
  compiledDocument: LastGoodDslDocument;
  output: PrintOutput | SvgOutput;
  evaluation: EvaluationResult;
}): OutputPlan => {
  const layout = outputLayout(compiledDocument, output.layoutId);
  const elementsById = validateElementOwnership(compiledDocument.document.elements);
  const selectedLayers = selectedOutputLayerIdentities(compiledDocument, output);
  const { membershipFor, generatedTemplateById } = outputLayers(compiledDocument, evaluation, elementsById);
  const selectsLayer = (elementId: ElementId, membership: EffectiveDrawableLayer) => {
    if(selectedLayers.allByName.has(membership.layerName))return true;
    if(selectedLayers.ordinary.has(membership.layerIdentity)){
      const rootId=compiledDocument.moduleRuntimeContext?.rootDocumentId??compiledDocument.moduleMaterialization?.rootDocumentId;
      if(membership.ownerInstancePath===undefined||membership.layerIdentity===DEFAULT_SOURCE_LAYER_ID||
        (membership.ownerInstancePath.length===0&&membership.layerDocumentId===rootId))return true;
    }
    const requested = selectedLayers.publicByLayer.get(membership.layerIdentity);
    if (!requested) return false;
    if(membership.ownerInstancePath!==undefined)return requested.some(slot=>slot.documentId===membership.layerDocumentId&&
      slot.instancePath.length===membership.ownerInstancePath!.length&&slot.instancePath.every((id,index)=>membership.ownerInstancePath![index]===id));
    const sourceId = generatedTemplateById.get(elementId) ?? elementId;
    const origin = compiledDocument.moduleMaterialization?.originByRuntimeElementId.get(sourceId);
    const path = origin?.runtimeInstancePath ?? origin?.instancePath;
    if (!path?.length || (compiledDocument.moduleRuntimeContext && !origin?.runtimeInstancePath)) return false;
    // The effective Layer can be inherited by a nested instance. Require the
    // exact receiver path as an ancestor, together with the winning Layer's
    // defining document, rather than matching peers or comparing display names.
    return requested.some(slot => slot.documentId === membership.layerDocumentId &&
      slot.instancePath.length <= path.length && slot.instancePath.every((id, index) => path[index] === id));
  };
  const placementSelections=new Map(layout.placements.map(placement=>[placement.id,resolvePlacementSelection(compiledDocument,placement,elementsById)]));
  const { roots: dependencyRoots, requiredMirrorCopyOwnerIds } = outputSelectionRoots(
    compiledDocument,
    layout,
    selectsLayer,
    elementsById,
    evaluation,
    membershipFor,
    placementSelections
  );
  for (const placement of layout.placements) {
    if (placement.origin.kind !== "localOrigin") {
      if (!elementsById.has(placement.origin.pointId)) {
        throw new OutputPlanError(`Placement ${placement.id} has unresolved origin ${placement.origin.pointId}.`);
      }
      dependencyRoots.add(placement.origin.pointId);
    }
  }
  assertOutputCompilerDiagnosticsAreScoped(compiledDocument, dependencyRoots);
  assertOutputEvaluationErrorsAreScoped(compiledDocument, evaluation, dependencyRoots);
  assertRequiredMirrorCopyPreviews(requiredMirrorCopyOwnerIds, evaluation);
  const placements = layout.placements.map((placement) => resolvedPlacement(
    placement,
    layout,
    compiledDocument,
    evaluation,
    compiledDocument.document.elements,
    selectsLayer,
    membershipFor,
    placementSelections.get(placement.id)!
  ));
  const generatedDrawableTemplates = new Map(placements.flatMap(placement=>placement.drawables.flatMap(drawable=>{
    const templateId=generatedTemplateById.get(drawable.elementId);
    return templateId===undefined?[]:[[drawable.elementId,templateId] as const];
  })));
  const generatedMetadata = generatedDrawableTemplates.size ? {generatedTemplateEntries:[...generatedDrawableTemplates]} : {};
  const outputIndex = outputSourceIndex(compiledDocument, output.id);
  if (!("paper" in output)) {
    const marginMm = resolveNumeric({ value: output.margin, occurrence: propertyBindingOccurrenceKey(outputIndex, "margin"), compiledDocument, evaluation });
    return outputPlanFromResolvedPlacements({
      kind: "svg",
      ...generatedMetadata,
      ...(evaluation.labelPresentation ? { labelFont: evaluation.labelPresentation.face } : {}),
      outputId: output.id,
      outputName: output.name,
      layoutId: output.layoutId,
      marginMm
    }, placements);
  }
  const paperDimensions=printPaperDimensions(output.paper,output.orientation==="landscape"?"landscape":"portrait");
  if (!paperDimensions) throw new OutputPlanError(`Unsupported print paper: ${output.paper}.`);
  const {paperWidthMm,paperHeightMm}=paperDimensions;
  const overlapMm = resolveNumeric({ value: output.overlap, occurrence: propertyBindingOccurrenceKey(outputIndex, "overlap"), compiledDocument, evaluation });
  return outputPlanFromResolvedPlacements({
    kind: "print",
    ...generatedMetadata,
    ...(evaluation.labelPresentation ? { labelFont: evaluation.labelPresentation.face } : {}),
    outputId: output.id,
    outputName: output.name,
    layoutId: output.layoutId,
    paper: output.paper,
    orientation: output.orientation,
    paperWidthMm,
    paperHeightMm,
    overlapMm
  }, placements);
};

/** Evaluate one output with the canonical document evaluator and scoped failures. */
export const evaluateOutputPlan = async ({
  compiledDocument,
  output,
  evaluate = evaluateElementsReference
}: {
  compiledDocument: LastGoodDslDocument;
  output: PrintOutput | SvgOutput;
  evaluate?: OutputEvaluation;
}) => {
  const evaluation = await evaluate(
    compiledDocument.document.elements,
    buildEvaluationOptions({
      compiledDocument,
      evaluationLimitIndex: compiledDocument.document.evaluationLimitIndex
    })
  );
  return buildOutputPlan({ compiledDocument, output, evaluation });
};

export const tryBuildOutputPlan = (input: Parameters<typeof buildOutputPlan>[0]) => {
  try {
    return { ok: true as const, plan: buildOutputPlan(input) };
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : String(error) };
  }
};
