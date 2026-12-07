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
import type { ScreenPoint } from "./DrawingCanvasHitTest";
import { canvasDirectionArrowGeometryForPath } from "./canvasDirectionArrow";
import { LabelTextRuns } from "./LabelTextRuns";

type CanvasOverlayProps = {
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
  overlayIdentityCandidates?: CanvasIdentityCandidate[];
  mirrorCopyPreviewLabels?: readonly MirrorCopyPreviewLabel[];
  selectedBezierEditingHelper: BezierEditingHelperOverlay | null;
  selectedExtractEditingHelper?: { points: ScreenPoint[] } | null;
  selectedBezierHandles: BezierHandleOverlay[];
  overlayPointPickCandidates: PointPickCandidate[];
  selectedElementIdSet: Set<ElementId>;
  draftLinePickElementIds: Set<ElementId>;
  /** Transient Pick selections, kept visually separate from ordinary Canvas selection. */
  pickSelectedElementIdSet?: ReadonlySet<ElementId>;
  draftPointPickReferenceKeys?: ReadonlySet<string>;
  /** Overlay lines that the active line/numeric pick would actually accept. */
  pickCandidateLineIds: Set<ElementId>;
  selectedElementId: ElementId | null;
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
  overlayIdentityCandidates = [],
  mirrorCopyPreviewLabels = [],
  selectedBezierEditingHelper,
  selectedExtractEditingHelper,
  selectedBezierHandles,
  overlayPointPickCandidates,
  selectedElementIdSet,
  draftLinePickElementIds,
  pickSelectedElementIdSet = new Set(),
  draftPointPickReferenceKeys = new Set(),
  pickCandidateLineIds,
  selectedElementId,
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
  const lineOverlayClass = (elementId: ElementId) =>
    [
      selectedElementIdSet.has(elementId) && !pickSelected(elementId) ? "overlay-selected-line" : "",
      pickSelected(elementId) ? "overlay-pick-selected-line" : "",
      draftLinePickElementIds.has(elementId) ? "overlay-draft-line-pick" : ""
    ].filter(Boolean).join(" ");
  const draftLinePickMarker = (
    elementId: ElementId,
    center: { x: number; y: number }
  ) =>
    draftLinePickElementIds.has(elementId) ? (
      <g className="overlay-draft-line-pick-marker">
        <circle cx={center.x} cy={center.y} r={9} />
        <path d={`M ${center.x - 4} ${center.y} L ${center.x - 1} ${center.y + 3} L ${center.x + 5} ${center.y - 4}`} />
      </g>
    ) : null;
  const centerOf = (points: readonly { x: number; y: number }[]) =>
    points[Math.floor(points.length / 2)] ?? { x: 0, y: 0 };
  const pickCandidateAttributes = (elementId: ElementId) => ({
    "data-numeric-reference-candidate":
      isNumericReferencePickActive && pickCandidateLineIds.has(elementId) ? "true" : undefined,
    "data-line-pick-candidate":
      isLinePickActive && pickCandidateLineIds.has(elementId) ? "true" : undefined
  });
  const renderLineLikePolyline = (
    elementId: ElementId,
    points: readonly ScreenPoint[],
    pointerTransparent = false
  ) => {
    const screenPath = points.map(({ x, y }) => `${x},${y}`).join(" ");
    const isPickSelected = pickSelected(elementId);
    return (
      <g key={elementId}>
        {selectedElementIdSet.has(elementId) && isPickSelected ? (
          <polyline
            points={screenPath}
            className="overlay-selected-line overlay-normal-selection-layer"
            data-normal-selection="true"
            style={{ pointerEvents: "none" }}
          />
        ) : null}
        <polyline
          points={screenPath}
          className={lineOverlayClass(elementId)}
          data-pick-selection={isPickSelected ? "true" : undefined}
          {...pickCandidateAttributes(elementId)}
          style={pointerTransparent ? { pointerEvents: "none" } : undefined}
        />
        {draftLinePickMarker(elementId, centerOf(points))}
      </g>
    );
  };
  const selectedLabels = selectedElementIdSet.size > 0
    ? overlayTexts.filter(({ text }) => selectedElementIdSet.has(text.elementId))
    : [];
  const labelTextProps = ({ text, screen, fontSizePx }: CanvasOverlayText) => ({
    text: text.text,
    x: screen.x,
    y: screen.y,
    anchor: "top-left" as const,
    fontSize: fontSizePx,
    transform: text.angleDeg ? `rotate(${-(text.angleDeg % 360)} ${screen.x} ${screen.y})` : undefined
  });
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
      x={candidate.representativeScreen.x + 8}
      y={candidate.representativeScreen.y - 8}
      fill="var(--canvas-foreground)"
      style={{ fontSize: 12, pointerEvents: "none" }}
    >
      {candidate.name}
    </text>
  );
  const primaryIdentity = selectedElementId === null ? undefined : identityCandidatesById.get(selectedElementId);
  if (primaryIdentity) identityCandidatesById.delete(primaryIdentity.elementId);
  const previewIdentityLabels = geometryNamesEnabled ? mirrorCopyPreviewLabels.map((label) => (
    <text
      key={`mirror-copy-preview-label-${label.ownerId}`}
      data-mirror-copy-preview-label={label.ownerId}
      x={label.anchor.x + 8}
      y={label.anchor.y - 8}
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
    {overlayLines.map(({ line, start, end }) => (
      <g key={line.elementId}>
        {selectedElementIdSet.has(line.elementId) && pickSelected(line.elementId) ? (
          <line
            x1={start.x}
            y1={start.y}
            x2={end.x}
            y2={end.y}
            className="overlay-selected-line overlay-normal-selection-layer"
            data-normal-selection="true"
            style={{ pointerEvents: "none" }}
          />
        ) : null}
        <line
          x1={start.x}
          y1={start.y}
          x2={end.x}
          y2={end.y}
          className={lineOverlayClass(line.elementId)}
          data-pick-selection={pickSelected(line.elementId) ? "true" : undefined}
          {...pickCandidateAttributes(line.elementId)}
        />
        {draftLinePickMarker(line.elementId, { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 })}
      </g>
    ))}
    {overlayCurves.map(({ curve, points }) => (
      <g key={curve.elementId}>
        {selectedElementIdSet.has(curve.elementId) && pickSelected(curve.elementId) ? (
          <polyline
            points={points.map((point) => `${point.x},${point.y}`).join(" ")}
            className="overlay-selected-line overlay-normal-selection-layer"
            data-normal-selection="true"
            style={{ pointerEvents: "none" }}
          />
        ) : null}
        <polyline
          points={points.map((point) => `${point.x},${point.y}`).join(" ")}
          className={lineOverlayClass(curve.elementId)}
          data-pick-selection={pickSelected(curve.elementId) ? "true" : undefined}
          {...pickCandidateAttributes(curve.elementId)}
        />
        {draftLinePickMarker(curve.elementId, centerOf(points))}
      </g>
    ))}
    {overlayArcs.map(({ arc, points }) => (
      <g key={arc.elementId}>
        {selectedElementIdSet.has(arc.elementId) && pickSelected(arc.elementId) ? (
          <polyline
            points={points.map((point) => `${point.x},${point.y}`).join(" ")}
            className="overlay-selected-line overlay-normal-selection-layer"
            data-normal-selection="true"
            style={{ pointerEvents: "none" }}
          />
        ) : null}
        <polyline
          points={points.map((point) => `${point.x},${point.y}`).join(" ")}
          className={lineOverlayClass(arc.elementId)}
          data-pick-selection={pickSelected(arc.elementId) ? "true" : undefined}
          {...pickCandidateAttributes(arc.elementId)}
        />
        {draftLinePickMarker(arc.elementId, centerOf(points))}
      </g>
    ))}
    {overlayOffsetLines.map(({ line, points }) => (
      <g key={line.elementId}>
        {selectedElementIdSet.has(line.elementId) && pickSelected(line.elementId) ? (
          <polyline
            points={points.map((point) => `${point.x},${point.y}`).join(" ")}
            className="overlay-selected-line overlay-normal-selection-layer"
            data-normal-selection="true"
            style={{ pointerEvents: "none" }}
          />
        ) : null}
        <polyline
          points={points.map((point) => `${point.x},${point.y}`).join(" ")}
          className={lineOverlayClass(line.elementId)}
          data-pick-selection={pickSelected(line.elementId) ? "true" : undefined}
          {...pickCandidateAttributes(line.elementId)}
        />
        {draftLinePickMarker(line.elementId, centerOf(points))}
      </g>
    ))}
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
    {selectedBezierHandles.map((handle) => (
      <g key={handle.id} className="overlay-bezier-handle">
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
          r={5}
          className="overlay-bezier-handle-point"
        />
      </g>
    ))}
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
    {overlayTexts.map(label => {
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
      const shouldShowPoint = showCanvasPoints || isSelected || isPointPickActive || isPickSelected;
      return (
        <g key={point.elementId}>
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
                }`}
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
