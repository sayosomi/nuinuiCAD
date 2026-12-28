import { canvasIdentityLabelPosition, textHitCorners } from "./DrawingCanvasHitTest";
import type { DrawingModifierStroke, ElementId } from "../types/geometry";
import { pickRefForOption, pickRefKey } from "../model/pickReferences";
import type { ViewportSize } from "./canvasViewport";
import type { ModuleInstanceSelectionFrameOverlay } from "./moduleInstanceSelectionFrame";
import {
  canvasThemeColorForRole,
  canvasThemeCssVariables,
  type CanvasTheme
} from "./canvasTheme";
import type {
  CanvasRectangleMembershipMode,
  ScreenSelectionRectangle
} from "./canvasRectangleSelection";
import type {
  BezierEditingHelperOverlay,
  BezierHandleOverlay,
  CanvasOverlayArc,
  CanvasOverlayCurve,
  CanvasOverlayJoinedPath,
  CanvasIdentityCandidate,
  CanvasOverlayLine,
  CanvasOverlayOffsetLine,
  CanvasOverlayPoint,
  CanvasOverlayPolyline,
  CanvasOverlayText,
  PointPickCandidate
} from "./DrawingCanvasTypes";
import { POINT_HIT_RADIUS_PX, type ScreenPoint } from "./DrawingCanvasHitTest";
import { canvasDirectionArrowGeometryForPath } from "./canvasDirectionArrow";
import { LabelTextRuns } from "./LabelTextRuns";
import { sourceOwnerCaptionText } from "../model/sourceLexicalCaptions";

type CanvasOverlayProps = {
  labelFontFamily?: string;
  viewportSize: ViewportSize;
  moduleInstanceSelectionFrames?: readonly ModuleInstanceSelectionFrameOverlay[];
  overlayLines: CanvasOverlayLine[];
  overlayArcs: CanvasOverlayArc[];
  overlayCurves: CanvasOverlayCurve[];
  overlayOffsetLines: CanvasOverlayOffsetLine[];
  overlayJoinedPaths?: CanvasOverlayJoinedPath[];
  overlayPolylines?: CanvasOverlayPolyline[];
  rectangleSelection?: {
    rectangle: ScreenSelectionRectangle;
    mode: CanvasRectangleMembershipMode;
  } | null;
  overlayPoints: CanvasOverlayPoint[];
  overlayTexts: CanvasOverlayText[];
  ordinaryLabelsPainted?: boolean;
  overlayIdentityCandidates?: CanvasIdentityCandidate[];
  mirrorCopyPreviewLabels?: readonly MirrorCopyPreviewLabel[];
  mirrorCopySelectionPaths?: readonly MirrorCopySelectionPath[];
  selectedBezierEditingHelper: BezierEditingHelperOverlay | null;
  selectedExtractEditingHelper?: { points: ScreenPoint[] } | null;
  selectedBezierHandles: BezierHandleOverlay[];
  draggablePointIds?: ReadonlySet<ElementId>;
  draggableHandleIds?: ReadonlySet<string>;
  confirmedDraggablePointId?: ElementId;
  highlightedDragIdentity?: { elementId: ElementId; handleId?: string; bezierHandle?: BezierHandleOverlay } | null;
  overlayPointPickCandidates: PointPickCandidate[];
  selectedElementIdSet: Set<ElementId>;
  draftLinePickElementIds: Set<ElementId>;
  /** Transient Pick selections, kept visually separate from ordinary Canvas selection. */
  pickSelectedElementIdSet?: ReadonlySet<ElementId>;
  draftPointPickReferenceKeys?: ReadonlySet<string>;
  /** Overlay lines that the active line/numeric pick would actually accept. */
  pickCandidateLineIds: Set<ElementId>;
  selectedElementId: ElementId | null;
  generatedPrimaryElementId?: ElementId | null;
  canvasTheme: CanvasTheme;
  effectiveDrawingModifierStrokes?: ReadonlyMap<ElementId, DrawingModifierStroke>;
  showCanvasPointNames: boolean;
  showCanvasGeometryNames: boolean;
  showCanvasPoints: boolean;
  showCanvasDirectionArrows?: boolean;
  isPointPickActive: boolean;
  isNumericReferencePickActive: boolean;
  isLinePickActive: boolean;
  hoveredElementIds: ReadonlySet<ElementId>;
  hoverRepresentativeElementId: ElementId | null;
};

export type MirrorCopySelectionPath = {
  ownerId: ElementId;
  points: readonly ScreenPoint[];
  widthPx: number;
};

export type MirrorCopyPreviewLabel = {
  ownerId: ElementId;
  name: string;
  anchor: ScreenPoint;
};

const drawingModifierColor = (stroke: DrawingModifierStroke, canvasTheme: CanvasTheme) =>
  stroke.color.kind === "fixed"
    ? stroke.color.hex
    : canvasThemeColorForRole(canvasTheme, stroke.color.role);

export const CanvasOverlay = ({
  viewportSize,
  moduleInstanceSelectionFrames = [],
  overlayLines,
  overlayArcs,
  overlayCurves,
  overlayOffsetLines,
  overlayJoinedPaths = [],
  overlayPolylines = [],
  rectangleSelection = null,
  overlayPoints,
  overlayTexts,
  labelFontFamily,
  ordinaryLabelsPainted = false,
  overlayIdentityCandidates = [],
  mirrorCopyPreviewLabels = [],
  mirrorCopySelectionPaths = [],
  selectedBezierEditingHelper,
  selectedExtractEditingHelper,
  selectedBezierHandles,
  draggablePointIds,
  draggableHandleIds,
  confirmedDraggablePointId,
  highlightedDragIdentity,
  overlayPointPickCandidates,
  selectedElementIdSet,
  draftLinePickElementIds,
  pickSelectedElementIdSet = new Set(),
  draftPointPickReferenceKeys = new Set(),
  pickCandidateLineIds,
  selectedElementId,
  generatedPrimaryElementId,
  canvasTheme,
  effectiveDrawingModifierStrokes,
  showCanvasPointNames,
  showCanvasGeometryNames,
  showCanvasPoints,
  showCanvasDirectionArrows = false,
  isPointPickActive,
  isNumericReferencePickActive,
  isLinePickActive,
  hoveredElementIds,
  hoverRepresentativeElementId
}: CanvasOverlayProps) => {
  const pickSelected = (elementId: ElementId) =>
    pickSelectedElementIdSet.has(elementId) || draftLinePickElementIds.has(elementId);
  const linePickSelectionMarker = (center: ScreenPoint) => (
    <g className="overlay-draft-line-pick-marker" pointerEvents="none">
      <circle cx={center.x} cy={center.y} r={9} />
      <path d={`M ${center.x - 4} ${center.y} L ${center.x - 1} ${center.y + 3} L ${center.x + 5} ${center.y - 4}`} />
    </g>
  );
  const centerOf = (points: readonly ScreenPoint[]) => points[Math.floor(points.length / 2)];
  const pickCandidateAttributes = (elementId: ElementId) => ({
    "data-numeric-reference-candidate":
      isNumericReferencePickActive && pickCandidateLineIds.has(elementId) ? "true" : undefined,
    "data-line-pick-candidate":
      isLinePickActive && pickCandidateLineIds.has(elementId) ? "true" : undefined
  });
  const candidateOverridesNormal = (elementId: ElementId) =>
    (isNumericReferencePickActive || isLinePickActive) && pickCandidateLineIds.has(elementId);
  const normalLineSelectionStyle = (width: number, isPickSelected = false) => ({
    pointerEvents: "none" as const,
    strokeWidth: Math.max(isPickSelected ? 13 : 10, width + 9)
  });
  type LineShape =
    | { x1: number; y1: number; x2: number; y2: number }
    | { points: string };
  const renderLineLike = (
    elementId: ElementId,
    shape: LineShape,
    markerCenter: ScreenPoint | undefined,
    pointerTransparent = false
  ) => {
    const isPickSelected = pickSelected(elementId);
    const isSelected = selectedElementIdSet.has(elementId);
    const showNormalLayer = isSelected && (isPickSelected || !candidateOverridesNormal(elementId));
    const candidateAttributes = pickCandidateAttributes(elementId);
    const Line = "points" in shape ? "polyline" : "line";
    const interactionClass = [
      isSelected && !isPickSelected && !showNormalLayer ? "overlay-selected-line" : "",
      isPickSelected ? "overlay-pick-selected-line" : "",
      draftLinePickElementIds.has(elementId) ? "overlay-draft-line-pick" : ""
    ].filter(Boolean).join(" ");
    return (
      <g key={elementId}>
        {showNormalLayer ? (
          <Line
            {...shape}
            className={isPickSelected
              ? "overlay-selected-line overlay-normal-selection-layer"
              : "overlay-selected-line"}
            data-normal-selection={isPickSelected ? "true" : undefined}
            style={normalLineSelectionStyle(effectiveDrawingModifierStrokes?.get(elementId)?.widthPx ?? 1, isPickSelected)}
          />
        ) : null}
        <Line
          {...shape}
          className={interactionClass}
          data-pick-selection={isPickSelected ? "true" : undefined}
          {...candidateAttributes}
          style={pointerTransparent ? { pointerEvents: "none" } : undefined}
        />
        {isPickSelected && markerCenter ? linePickSelectionMarker(markerCenter) : null}
      </g>
    );
  };
  const renderLineLikePolyline = (
    elementId: ElementId,
    points: readonly ScreenPoint[],
    pointerTransparent = false
  ) => renderLineLike(
    elementId, { points: points.map(({ x, y }) => `${x},${y}`).join(" ") },
    centerOf(points), pointerTransparent
  );
  const selectedLabels = selectedElementIdSet.size > 0
    ? overlayTexts.filter(({ text }) => selectedElementIdSet.has(text.elementId))
    : [];
  const labelTextProps = ({ text, screen, fontSizePx, labelReceipt }: CanvasOverlayText) => {
    const origin = text.anchorPosition && text.anchorPosition !== "topLeft"
      ? textHitCorners({ text: text.text, screen, fontSizePx, labelReceipt, angleDeg: text.angleDeg,
        anchorPosition: text.anchorPosition })[0] ?? screen
      : screen;
    return {
      text: text.text,
      fontFamily: labelFontFamily,
      x: origin.x,
      y: origin.y,
      anchor: "top-left" as const,
      fontSize: fontSizePx,
      transform: text.angleDeg ? `rotate(${-(text.angleDeg % 360)} ${origin.x} ${origin.y})` : undefined
    };
  };
  const pointNamesEnabled = showCanvasPointNames;
  const geometryNamesEnabled = showCanvasGeometryNames;
  const identityCandidatesById = new Map<ElementId, CanvasIdentityCandidate>();
  for (const candidate of overlayIdentityCandidates) {
    if (!candidate.name || !candidate.name.trim() || identityCandidatesById.has(candidate.elementId)) continue;
    const persistent = candidate.kind === "point" ? pointNamesEnabled : geometryNamesEnabled;
    const isPrimarySelected = candidate.elementId === selectedElementId;
    if (persistent || isPrimarySelected || candidate.elementId === hoverRepresentativeElementId) {
      identityCandidatesById.set(candidate.elementId, candidate);
    }
  }
  const renderIdentityLabel = (candidate: CanvasIdentityCandidate) => (
    <text
      key={`identity-${candidate.elementId}`}
      className={[
        "overlay-element-identity",
        candidate.elementId === selectedElementId ? "overlay-element-identity-primary-selected" : "",
        hoveredElementIds.has(candidate.elementId) ? "overlay-element-identity-hovered" : ""
      ].filter(Boolean).join(" ")}
      data-element-identity={candidate.elementId}
      {...canvasIdentityLabelPosition(candidate.representativeScreen)}
      fill="var(--canvas-foreground)"
      style={{ fontSize: 12, pointerEvents: "none" }}
    >
      {candidate.elementId === generatedPrimaryElementId && candidate.elementId === selectedElementId &&
        candidate.ownerCaptions?.some(caption => caption.kind === "instance")
        ? `${sourceOwnerCaptionText(candidate.ownerCaptions)} › ${candidate.name}`
        : candidate.name}
    </text>
  );
  const selectedFixedPoint = draggablePointIds?.size && selectedElementId !== null &&
    !draggablePointIds.has(selectedElementId)
    ? overlayPoints.find(({ point }) => point.elementId === selectedElementId)?.screen
    : undefined;
  const confirmedDragPoint = confirmedDraggablePointId && draggablePointIds?.has(confirmedDraggablePointId)
    ? overlayPoints.find(({ point }) => point.elementId === confirmedDraggablePointId)?.screen
    : undefined;
  const primaryIdentity = selectedElementId === null ? undefined : identityCandidatesById.get(selectedElementId);
  if (primaryIdentity) identityCandidatesById.delete(primaryIdentity.elementId);
  const previewIdentityLabels = geometryNamesEnabled ? mirrorCopyPreviewLabels.map((label) => (
    <text
      key={`mirror-copy-preview-label-${label.ownerId}`}
      data-mirror-copy-preview-label={label.ownerId}
      {...canvasIdentityLabelPosition(label.anchor)}
      fill="var(--canvas-foreground)"
      style={{ fontSize: 12, pointerEvents: "none" }}
    >
      {label.name}
    </text>
  )) : [];
  const identityLabels = [...identityCandidatesById.values()].map(renderIdentityLabel).concat(previewIdentityLabels);
  // In the same SVG, the last name paints on top. Preserve every other
  // name's relative order, including the display-only mirror-copy previews.
  if (primaryIdentity) identityLabels.push(renderIdentityLabel(primaryIdentity));
  const directionArrowsFor = (elementId: ElementId, points: readonly ScreenPoint[]) => {
    const geometry = canvasDirectionArrowGeometryForPath(points);
    return geometry ? [{ elementId, ...geometry }] : [];
  };
  const directionArrows = showCanvasDirectionArrows ? [
    ...overlayLines.flatMap(({ line, start, end }) => directionArrowsFor(line.elementId, [start, end])),
    ...overlayArcs.flatMap(({ arc, points }) => directionArrowsFor(arc.elementId, points)),
    ...overlayCurves.flatMap(({ curve, points }) => directionArrowsFor(curve.elementId, points)),
    ...overlayOffsetLines.flatMap(({ line, points }) => directionArrowsFor(line.elementId, points)),
    ...overlayJoinedPaths.flatMap(({ line, points }) => directionArrowsFor(line.elementId, points)),
    ...overlayPolylines.flatMap(({ polyline, points }) => directionArrowsFor(polyline.elementId, points))
  ] : [];

  return (
  <svg
    className="drawing-overlay"
    style={canvasThemeCssVariables(canvasTheme)}
    viewBox={`0 0 ${viewportSize.width} ${viewportSize.height}`}
    aria-hidden="true"
  >
    {overlayLines.map(({ line, start, end }) => renderLineLike(
      line.elementId, { x1: start.x, y1: start.y, x2: end.x, y2: end.y },
      { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 }
    ))}
    {overlayCurves.map(({ curve, points }) => renderLineLikePolyline(curve.elementId, points))}
    {overlayArcs.map(({ arc, points }) => renderLineLikePolyline(arc.elementId, points))}
    {overlayOffsetLines.map(({ line, points }) => renderLineLikePolyline(line.elementId, points))}
    {overlayJoinedPaths.map(({ line, points }) => renderLineLikePolyline(line.elementId, points))}
    {/* Polylines are already hit-tested against their Canvas geometry. */}
    {overlayPolylines.map(({ polyline, points }) => renderLineLikePolyline(polyline.elementId, points, true))}
    {directionArrows.map(({ elementId, center, direction }) => {
      const normal = { x: -direction.y, y: direction.x };
      const point = (along: number, across: number) => ({
        x: center.x + direction.x * along + normal.x * across,
        y: center.y + direction.y * along + normal.y * across
      });
      const arrowPoints = [
        point(10, 0),
        point(0, 6),
        point(0, 2.6),
        point(-10, 2.6),
        point(-10, -2.6),
        point(0, -2.6),
        point(0, -6)
      ].map(({ x, y }) => `${x},${y}`).join(" ");
      return (
        <polygon
          key={`direction-${elementId}`}
          points={arrowPoints}
          className="overlay-direction-arrow"
          data-canvas-direction-arrow={elementId}
          fill={canvasTheme.accent}
          stroke={canvasTheme.background}
          strokeWidth={1.5}
          vectorEffect="non-scaling-stroke"
          style={{ pointerEvents: "none" }}
        />
      );
    })}
    {mirrorCopySelectionPaths.map(({ ownerId, points, widthPx }, index) => (
      selectedElementIdSet.has(ownerId) && points.length > 1 ? (
        <polyline
          key={`mirror-selection-${ownerId}-${index}`}
          data-mirror-copy-selection={ownerId}
          points={points.map(point => `${point.x},${point.y}`).join(" ")}
          className="overlay-selected-line"
          style={normalLineSelectionStyle(widthPx)}
          aria-hidden="true"
        />
      ) : null
    ))}
    {moduleInstanceSelectionFrames.map((frame) => (
      <g
        key={`module-instance-frame-${frame.instanceId}`}
        data-module-instance-selection-frame={frame.instanceId}
        style={{ pointerEvents: "none" }}
      >
        <rect
          x={frame.left}
          y={frame.top}
          width={frame.width}
          height={frame.height}
          fill="none"
          stroke="var(--canvas-selection-outline)"
          strokeWidth={1.5}
          strokeDasharray="6 4"
          vectorEffect="non-scaling-stroke"
          style={{ pointerEvents: "none" }}
        />
        <text
          x={frame.left + 2}
          y={Math.max(12, frame.top - 4)}
          data-module-instance-selection-label={frame.instanceId}
          fill="var(--canvas-selection)"
          style={{ fontSize: 12, fontWeight: 700, pointerEvents: "none" }}
        >
          {frame.name}
        </text>
      </g>
    ))}
    {selectedBezierEditingHelper ? (
      <polyline
        points={selectedBezierEditingHelper.points.map((point) => `${point.x},${point.y}`).join(" ")}
        className="overlay-bezier-editing-helper"
      />
    ) : null}
    {selectedExtractEditingHelper ? (
      <polyline
        points={selectedExtractEditingHelper.points.map(point => `${point.x},${point.y}`).join(" ")}
        className="overlay-bezier-editing-helper"
        data-extract-source-helper="true"
      />
    ) : null}
    {selectedBezierHandles.map((handle) => {
      const draggable = draggableHandleIds?.has(handle.id);
      const highlighted = (highlightedDragIdentity?.bezierHandle?.id ?? highlightedDragIdentity?.handleId) === handle.id;
      return (
        <g key={handle.id} className="overlay-bezier-handle"
          data-draggable-handle={draggable ? handle.id : undefined}
          data-drag-target-highlighted={highlighted ? "true" : undefined}>
          <line
            x1={handle.anchor.x}
            y1={handle.anchor.y}
            x2={handle.control.x}
            y2={handle.control.y}
            className="overlay-bezier-handle-line"
          />
          <circle
            cx={handle.control.x}
            cy={handle.control.y}
            r={highlighted ? 7 : 5}
            className="overlay-bezier-handle-point"
          />
          {draggable ? (
            <circle
              cx={handle.control.x}
              cy={handle.control.y}
              r={highlighted ? 13 : 10.5}
              className="overlay-draggable-target-ring"
              data-drag-target-highlighted={highlighted ? "true" : undefined}
            />
          ) : null}
        </g>
      );
    })}
    {selectedLabels.length > 0 ? (
      <g aria-hidden="true" pointerEvents="none">
        {selectedLabels.map(label => (
          <LabelTextRuns
            key={label.text.elementId}
            {...labelTextProps(label)}
            className="overlay-text-selection-emphasis"
          />
        ))}
      </g>
    ) : null}
    {(ordinaryLabelsPainted ? selectedLabels : overlayTexts).map(label => {
      const { text } = label;
      const isSelected = selectedElementIdSet.has(text.elementId);
      const modifierStroke = effectiveDrawingModifierStrokes?.get(text.elementId);
      const documentColor = modifierStroke
        ? drawingModifierColor(modifierStroke, canvasTheme)
        : canvasTheme.foreground;
      return (
        <LabelTextRuns
          key={text.elementId}
          {...labelTextProps(label)}
          className={isSelected ? "overlay-selected-text" : "overlay-text"}
          fill={isSelected ? canvasTheme.selection : documentColor}
        />
      );
    })}
    {overlayPoints.map(({ point, screen }) => {
      const isSelected = selectedElementIdSet.has(point.elementId);
      const isPrimarySelected = point.elementId === selectedElementId;
      const isPickSelected = pickSelected(point.elementId);
      const draggable = draggablePointIds?.has(point.elementId) === true;
      const highlighted = highlightedDragIdentity?.elementId === point.elementId &&
        !highlightedDragIdentity.bezierHandle && !highlightedDragIdentity.handleId;
      const shouldShowPoint = showCanvasPoints || draggable || isSelected || isPointPickActive || isPickSelected;
      const ringOccludedByFixedSelection = selectedFixedPoint?.x === screen.x && selectedFixedPoint?.y === screen.y;
      return (
        <g key={point.elementId}>
          {draggable && !ringOccludedByFixedSelection ? <circle cx={screen.x} cy={screen.y} r={highlighted ? 13 : 10.5}
            className="overlay-draggable-target-ring" data-draggable-point={point.elementId}
            data-drag-target-highlighted={highlighted ? "true" : undefined} /> : null}
          {shouldShowPoint ? (
            <>
              {isSelected ? (
                <circle
                  cx={screen.x}
                  cy={screen.y}
                  r={isPrimarySelected ? 9 : 7.5}
                  className="overlay-selected-point-glow"
                />
              ) : null}
              <circle
                cx={screen.x}
                cy={screen.y}
                r={isPrimarySelected ? 3.5 : isSelected ? 3.25 : 6}
                className={`overlay-draggable-point ${
                  isSelected ? "overlay-selected-point" : ""
                }${draggablePointIds && !draggable ? " overlay-fixed-point" : ""}`}
              />
              {isSelected && isPickSelected ? (
                <circle
                  cx={screen.x}
                  cy={screen.y}
                  r={isPrimarySelected ? 11 : 9}
                  className="overlay-pick-selected-point"
                  data-pick-selection="true"
                  style={{ pointerEvents: "none" }}
                />
              ) : null}
            </>
          ) : null}
        </g>
      );
    })}
    {/* Cursor ownership follows the confirmed hit; still dispatch through the viewport. */}
    {confirmedDragPoint ? (
      <circle cx={confirmedDragPoint.x} cy={confirmedDragPoint.y} r={POINT_HIT_RADIUS_PX}
        className="overlay-draggable-point" fill="transparent" data-confirmed-drag-cursor={confirmedDraggablePointId} />
    ) : null}
    {identityLabels}
    {isPointPickActive
      ? overlayPointPickCandidates.map((candidate, index) => (
          <circle
            key={`${candidate.label}-${index}`}
            cx={candidate.screen.x}
            cy={candidate.screen.y}
            r={7}
            className={`overlay-derived-point-pick-candidate ${
              candidate.candidateElementId && candidate.anchor.mode !== "coordinate" &&
              draftPointPickReferenceKeys.has(pickRefKey(pickRefForOption(candidate.candidateElementId, {
                kind: "point",
                label: candidate.label,
                anchor: candidate.anchor,
                ...(candidate.sourceReference ? { sourceReference: candidate.sourceReference } : {})
              }))) ? "overlay-draft-point-pick" : ""
            }`}
            data-pick-selection={candidate.candidateElementId && candidate.anchor.mode !== "coordinate" &&
              draftPointPickReferenceKeys.has(pickRefKey(pickRefForOption(candidate.candidateElementId, {
                kind: "point",
                label: candidate.label,
                anchor: candidate.anchor,
                ...(candidate.sourceReference ? { sourceReference: candidate.sourceReference } : {})
              }))) ? "true" : undefined}
          />
        ))
      : null}
    {rectangleSelection ? (
      <rect
        className="canvas-rectangle-selection"
        data-canvas-rectangle-selection={rectangleSelection.mode}
        x={rectangleSelection.rectangle.left}
        y={rectangleSelection.rectangle.top}
        width={rectangleSelection.rectangle.right - rectangleSelection.rectangle.left}
        height={rectangleSelection.rectangle.bottom - rectangleSelection.rectangle.top}
        fill="var(--canvas-selection)"
        fillOpacity={0.12}
        stroke="var(--canvas-selection)"
        strokeWidth={1.5}
        strokeDasharray={rectangleSelection.mode === "crossing" ? "6 4" : undefined}
        vectorEffect="non-scaling-stroke"
        style={{ pointerEvents: "none" }}
      />
    ) : null}
  </svg>
  );
};
