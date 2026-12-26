import { CanvasOwnerPath } from "./CanvasOwnerCaption";
import { useMemo } from "react";
import { createPortal } from "react-dom";
import { createElementNameContext, type ElementNameContext } from "@nuinuicad/nui-language";
import type { CadElement } from "../types/geometry";
import type { LineMeasurementCandidate } from "./DrawingCanvasHitTest";
import type {
  CanvasOverlapCandidateSession,
  CanvasHoverIdentityPopup,
  LinePickCandidate,
  LinePickCandidateMenu,
  MeasurementCandidateMenu,
  PointPickCandidate,
  PointPickCandidateMenu
} from "./DrawingCanvasTypes";
import type { ViewportSize } from "./canvasViewport";
import { placeCanvasPopup } from "./canvasPopupPlacement";
import { numericReferenceLabel, numericReferenceValue } from "./geometryDisplay";
import { CanvasMeasuredPopup } from "./CanvasMeasuredPopup";
import { CanvasOverlapCandidateMenu } from "./CanvasOverlapCandidateMenu";
import type { CanvasPresentation } from "./canvasPresentation";
import { CANVAS_ORDINARY_OVERLAP_ROW_PREFIX, canvasOverlapRowIdentity, canvasOverlapRowId, type CanvasOverlapRowIdentity } from "./canvasOverlapIdentity";

type CanvasCandidateMenusProps = {
  measurementCandidateMenu: MeasurementCandidateMenu | null;
  pointPickCandidateMenu: PointPickCandidateMenu | null;
  conversionPointMenu?: {
    anchor: { x: number; y: number };
    rows: { id: string; name: string; detail: string }[];
    activeIndex: number;
    visibleTopInset: number;
    onActivate: (index: number) => void;
    onPreview: (index: number, input: "pointer" | "focus", active: boolean) => void;
  } | null;
  linePickCandidateMenu: LinePickCandidateMenu | null;
  overlapCandidateSession: CanvasOverlapCandidateSession | null;
  overlapElements?: CadElement[];
  draggablePointIds?: ReadonlySet<string>;
  overlapPopupViewport?: HTMLDivElement | null;
  hoverIdentityCandidatePopup: CanvasHoverIdentityPopup | null;
  viewportSize: ViewportSize;
  onApplyMeasurementCandidate: (candidate: LineMeasurementCandidate) => void;
  onApplyPointPickCandidate: (candidate: PointPickCandidate) => void;
  onApplyLinePickCandidate: (candidate: LinePickCandidate) => void;
  onActivateOverlapCandidate: (index: number, identity: CanvasOverlapRowIdentity) => void;
  onFocusCanvas: () => void;
  presentation?: CanvasPresentation;
};

const overlapGroupPathFor = (elementId: string, context: ElementNameContext | null): string | undefined => {
  const element = context?.elementsById.get(elementId);
  if (!context || !element) return undefined;
  const { parentGroupId } = element;
  if (parentGroupId === undefined) return "::";

  // The qualified-name index can return a partial path for an incomplete
  // document. Only present a path when every ancestor is known and named.
  const visited = new Set([elementId]);
  let parentId: string | undefined = parentGroupId;
  while (parentId !== undefined) {
    if (visited.has(parentId)) return undefined;
    const parent = context.elementsById.get(parentId);
    if (!parent?.name.trim()) return undefined;
    visited.add(parentId);
    parentId = parent.parentGroupId;
  }
  return context.qualifiedNameById.get(parentGroupId);
};

export const CanvasCandidateMenus = ({
  measurementCandidateMenu,
  pointPickCandidateMenu,
  conversionPointMenu,
  linePickCandidateMenu,
  overlapCandidateSession,
  overlapElements,
  draggablePointIds,
  overlapPopupViewport,
  hoverIdentityCandidatePopup,
  viewportSize,
  onApplyMeasurementCandidate,
  onApplyPointPickCandidate,
  onApplyLinePickCandidate,
  onActivateOverlapCandidate,
  onFocusCanvas,
  presentation
}: CanvasCandidateMenusProps) => {
  const activeOverlapElements = overlapCandidateSession ? overlapElements : undefined;
  const overlapNameContext = useMemo(
    () => activeOverlapElements ? createElementNameContext(activeOverlapElements) : null,
    [activeOverlapElements]
  );
  const popupStyle = (screen: { x: number; y: number }, size: { width: number; height: number }) => {
    const placement = placeCanvasPopup(screen, size, viewportSize);
    return { left: placement.left, top: placement.top };
  };

  const ordinaryOverlapMenu = overlapCandidateSession ? (
    <CanvasOverlapCandidateMenu
      anchor={overlapCandidateSession.anchor}
      candidates={overlapCandidateSession.candidates.map((candidate) => {
        const { elementId, name, kind, bezierHandle, ownerPath, ownerCaptions } = candidate;
        const element = overlapNameContext?.elementsById.get(elementId);
        const knot = bezierHandle?.intermediatePointId && element?.type === "bezierCurve"
          ? element.intermediatePoints.findIndex(point => point.id === bezierHandle.intermediatePointId) + 1
          : 0;
        const detail = bezierHandle
          ? presentation?.text(`canvas.draggableHandle.${bezierHandle.role}`, bezierHandle.role) ?? bezierHandle.role
          : kind === "point" && draggablePointIds
            ? draggablePointIds.has(elementId)
              ? presentation?.text("canvas.draggablePoint.available", "ドラッグ可") ?? "ドラッグ可"
              : presentation?.text("canvas.draggablePoint.unavailable", "ドラッグ不可") ?? "ドラッグ不可"
            : kind;
        return { id: canvasOverlapRowId(canvasOverlapRowIdentity(candidate)), name, detail: knot > 0 ? `${detail} ${knot}` : detail,
          groupPath: ownerPath ?? overlapGroupPathFor(elementId, overlapNameContext),groupCaptions:ownerCaptions };
      })}
      className="canvas-overlap-candidate-menu--ordinary"
      activeIndex={overlapCandidateSession.activeIndex}
      viewportSize={viewportSize}
      idPrefix={CANVAS_ORDINARY_OVERLAP_ROW_PREFIX}
      ariaLabel={presentation?.text("canvas.candidate.overlapSelection", "重なった要素の選択候補") ?? "重なった要素の選択候補"}
      unnamedLabel={presentation?.text("canvas.candidate.unnamed", "(unnamed)") ?? "(unnamed)"}
      onFocusViewport={onFocusCanvas}
      onActivate={(index) => {
        const candidate = overlapCandidateSession.candidates[index];
        if (candidate) onActivateOverlapCandidate(index, canvasOverlapRowIdentity(candidate));
      }}
    />
  ) : null;

  const conversionMenu = conversionPointMenu ? (
    <CanvasOverlapCandidateMenu
      anchor={conversionPointMenu.anchor}
      candidates={conversionPointMenu.rows}
      activeIndex={conversionPointMenu.activeIndex}
      viewportSize={viewportSize}
      visibleTopInset={conversionPointMenu.visibleTopInset}
      idPrefix="conversion-point-candidate"
      className="reference-pick-candidate-menu conversion-point-candidate-menu"
      referencePickAffordance
      ariaLabel={presentation?.text("canvas.candidate.point", "点選択候補") ?? "点選択候補"}
      onFocusViewport={onFocusCanvas}
      onActivate={conversionPointMenu.onActivate}
      onOptionPreview={conversionPointMenu.onPreview}
    />
  ) : null;

  return (
  <>
    {measurementCandidateMenu ? (
      <div
        className="numeric-reference-candidate-menu"
        style={popupStyle(measurementCandidateMenu.screen, { width: 250, height: 280 })}
        role="menu"
        aria-label={presentation?.text("canvas.candidate.numericReference", "数値参照候補") ?? "数値参照候補"}
      >
        {measurementCandidateMenu.candidates.map((candidate) => (
          <button
            key={`${candidate.line.elementId}-${candidate.property}`}
            type="button"
            role="menuitem"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => onApplyMeasurementCandidate(candidate)}
          >
            <span className="numeric-reference-candidate-main">
              <strong>{candidate.line.name}</strong>
              <span>{numericReferenceLabel(candidate.line, candidate.property, presentation)}</span>
            </span>
            <small>{numericReferenceValue(candidate.line, candidate.property, presentation)}</small>
          </button>
        ))}
      </div>
    ) : null}
    {conversionMenu && overlapPopupViewport ? createPortal(conversionMenu, overlapPopupViewport) : conversionMenu}
    {!conversionMenu && pointPickCandidateMenu ? (
      <div
        className="measurement-candidate-menu"
        style={popupStyle(pointPickCandidateMenu.screen, { width: 180, height: 220 })}
        role="menu"
        aria-label={presentation?.text("canvas.candidate.point", "点選択候補") ?? "点選択候補"}
      >
        {pointPickCandidateMenu.candidates.map((candidate) => (
          <button
            key={candidate.label}
            type="button"
            role="menuitem"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => onApplyPointPickCandidate(candidate)}
          >
            {candidate.label}
          </button>
        ))}
      </div>
    ) : null}
    {linePickCandidateMenu ? (
      <div
        className="line-pick-candidate-menu"
        style={popupStyle(linePickCandidateMenu.screen, { width: 180, height: 220 })}
        role="menu"
        aria-label={presentation?.text("canvas.candidate.line", "線選択候補") ?? "線選択候補"}
      >
        {linePickCandidateMenu.candidates.map((candidate) => (
          <button
            key={candidate.line.elementId}
            type="button"
            role="menuitem"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={() => onApplyLinePickCandidate(candidate)}
          >
            {candidate.line.name}
          </button>
        ))}
      </div>
    ) : null}
    {/* Ordinary overlap must escape the drawing stack, not the Canvas viewport. */}
    {ordinaryOverlapMenu && overlapPopupViewport
      ? createPortal(ordinaryOverlapMenu, overlapPopupViewport)
      : ordinaryOverlapMenu}
    {hoverIdentityCandidatePopup ? (
      <CanvasMeasuredPopup
        className="canvas-hover-identity-candidate-menu"
        pointer={hoverIdentityCandidatePopup.pointer}
        measurementKey={hoverIdentityCandidatePopup.candidates.map(({ elementId, name, kind, ownerPath,ownerCaptions }) =>
          `${elementId}:${name ?? ""}:${kind}:${ownerPath ?? ""}:${JSON.stringify(ownerCaptions)}`).join("|")}
        viewportSize={viewportSize}
        role="listbox"
        ariaLabel={presentation?.text("canvas.candidate.overlapNames", "重なった要素の名前") ?? "重なった要素の名前"}
      >
        {hoverIdentityCandidatePopup.candidates.map((candidate) => (
          <div key={candidate.elementId} role="option">
            <strong>{candidate.name}</strong>
            <small>{candidate.kind}{candidate.ownerCaptions!==undefined?<>{" · "}<CanvasOwnerPath captions={candidate.ownerCaptions}/></>
              :candidate.ownerPath?` · ${candidate.ownerPath}`:null}</small>
          </div>
        ))}
      </CanvasMeasuredPopup>
    ) : null}
  </>
  );
};
