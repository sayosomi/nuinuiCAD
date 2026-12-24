import { CanvasOwnerPath } from "./CanvasOwnerCaption";
import type { SourceLexicalCaption } from "../model/sourceLexicalCaptions";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEventHandler } from "react";
import { CanvasMeasuredPopup } from "./CanvasMeasuredPopup";
import type { ViewportSize } from "./canvasViewport";

export const ReferenceCandidateAffordance = ({ kind, expanded, legacyText = false }: {
  kind: "copy" | "pick" | "disclosure";
  expanded?: boolean;
  legacyText?: boolean;
}) => {
  const glyph = kind === "disclosure" ? expanded ? "▾" : "▸" : kind === "copy" ? "⧉" : "◉";
  return (
    <span aria-hidden="true" data-affordance={kind}
      className={legacyText ? undefined : "reference-candidate-affordance"}
      data-glyph={legacyText ? undefined : glyph}>
      {legacyText ? `${glyph} ` : null}
    </span>
  );
};

export type CanvasOverlapCandidatePresentation = {
  id: string;
  name: string | null;
  detail: string;
  groupPath?: string;
  groupCaptions?: readonly SourceLexicalCaption[];
};

type CanvasOverlapCandidateMenuProps = {
  anchor: { x: number; y: number };
  candidates: readonly CanvasOverlapCandidatePresentation[];
  activeIndex: number;
  viewportSize: ViewportSize;
  visibleTopInset?: number;
  idPrefix: string;
  ariaLabel: string;
  unnamedLabel?: string;
  className?: string;
  autoFocus?: boolean;
  referencePickAffordance?: boolean;
  contextMenuData?: string;
  disclosure?: { label: string; expanded: boolean; onToggle: () => void };
  activateFocusedOptionOnEnter?: boolean;
  onKeyDown?: KeyboardEventHandler<HTMLDivElement>;
  onFocusViewport: () => void;
  onActivate: (index: number) => void;
  onOptionPreview?: (index: number, input: "pointer" | "focus", active: boolean) => void;
};

export const CanvasPointCandidatePreview = ({
  candidateId, screen
}: {
  candidateId: string;
  screen: { x: number; y: number };
}) => (
  <circle
    data-reference-pick-menu-preview={candidateId}
    cx={screen.x}
    cy={screen.y}
    r={9}
    fill="none"
    stroke="var(--canvas-pick-candidate)"
    strokeWidth={3}
    opacity={0.95}
  />
);

export const CanvasOverlapCandidateMenu = ({
  anchor,
  candidates,
  activeIndex,
  viewportSize,
  visibleTopInset,
  idPrefix,
  ariaLabel,
  unnamedLabel = "(unnamed)",
  className = "",
  autoFocus = false,
  referencePickAffordance = false,
  contextMenuData,
  disclosure,
  activateFocusedOptionOnEnter = false,
  onKeyDown,
  onFocusViewport,
  onActivate,
  onOptionPreview
}: CanvasOverlapCandidateMenuProps) => {
  const candidateRowRefs = useRef(new Map<string, HTMLButtonElement>());
  const listboxRef = useRef<HTMLDivElement>(null);
  const [popupMeasurementRevision, setPopupMeasurementRevision] = useState(0);
  const hasDisclosure = Boolean(disclosure);
  const measurementKey = JSON.stringify(candidates.map(({ id, name, detail, groupPath,groupCaptions }) =>
    [id, name, detail, groupPath,groupCaptions]));
  const onPopupMeasured = useCallback(() => {
    setPopupMeasurementRevision((revision) => revision + 1);
  }, []);

  const activeCandidateId = candidates[activeIndex]?.id;
  useLayoutEffect(() => {
    if (activeCandidateId === undefined) return;
    const row = candidateRowRefs.current.get(activeCandidateId);
    if (!row) return;
    if (visibleTopInset === undefined) {
      row.scrollIntoView?.({ block: "nearest" });
      return;
    }
    const popup = row.closest<HTMLElement>("[data-canvas-popup-bounded='true']");
    if (!popup || popup.clientHeight <= 0) return;
    const rowRect = row.getBoundingClientRect();
    const popupRect = popup.getBoundingClientRect();
    const scrollTop = popupRect.top + popup.clientTop;
    const scrollBottom = scrollTop + popup.clientHeight;
    if (rowRect.top < scrollTop) popup.scrollTop -= scrollTop - rowRect.top;
    else if (rowRect.bottom > scrollBottom) popup.scrollTop += rowRect.bottom - scrollBottom;
  }, [activeCandidateId, measurementKey, popupMeasurementRevision, viewportSize.height, viewportSize.width, visibleTopInset]);

  useEffect(() => {
    if (hasDisclosure && autoFocus) listboxRef.current?.focus();
  }, [autoFocus, hasDisclosure]);

  const optionRows = candidates.map((candidate, index) => (
    <button
      key={candidate.id}
      id={`${idPrefix}-${candidate.id}`}
      ref={(element) => {
        if (element) candidateRowRefs.current.set(candidate.id, element);
        else candidateRowRefs.current.delete(candidate.id);
      }}
      type="button"
      role="option"
      data-reference-pick-focused-option={activateFocusedOptionOnEnter ? "true" : undefined}
      aria-selected={index === activeIndex}
      className={index === activeIndex ? "is-active" : ""}
      onKeyDown={activateFocusedOptionOnEnter ? (event) => {
        if (event.key !== "Enter") return;
        event.preventDefault();
        onActivate(index);
      } : undefined}
      onPointerEnter={onOptionPreview ? () => onOptionPreview(index, "pointer", true) : undefined}
      onPointerLeave={onOptionPreview ? () => onOptionPreview(index, "pointer", false) : undefined}
      onFocus={onOptionPreview ? () => onOptionPreview(index, "focus", true) : undefined}
      onBlur={onOptionPreview ? () => onOptionPreview(index, "focus", false) : undefined}
      onPointerDown={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onFocusViewport();
      }}
      onClick={() => {
        onFocusViewport();
        onActivate(index);
      }}
    >
      <strong>
        {referencePickAffordance ? <ReferenceCandidateAffordance kind="pick" /> : null}
        {candidate.name?.trim() || unnamedLabel}
      </strong>
      <small>{candidate.detail}</small>
      {candidate.groupPath!==undefined||candidate.groupCaptions!==undefined?(
        <small className="canvas-overlap-candidate-menu__group-path">
          {candidate.groupCaptions!==undefined?<CanvasOwnerPath captions={candidate.groupCaptions}/>:candidate.groupPath}
        </small>
      ):null}
    </button>
  ));

  return (
    <CanvasMeasuredPopup
      className={["canvas-overlap-candidate-menu", className].filter(Boolean).join(" ")}
      pointer={anchor}
      measurementKey={measurementKey}
      viewportSize={viewportSize}
      visibleTopInset={visibleTopInset}
      onMeasuredSizeChange={visibleTopInset === undefined ? undefined : onPopupMeasured}
      role={disclosure ? undefined : "listbox"}
      ariaLabel={disclosure ? undefined : ariaLabel}
      ariaActiveDescendant={disclosure ? undefined : `${idPrefix}-${candidates[activeIndex]?.id ?? ""}`}
      tabIndex={disclosure ? undefined : autoFocus ? 0 : undefined}
      autoFocus={disclosure ? false : autoFocus}
      contextMenuData={contextMenuData}
      onKeyDown={onKeyDown}
      onPointerDown={(event) => event.stopPropagation()}
    >
      {disclosure ? (
        <div
          className="canvas-overlap-candidate-menu__contents"
          style={visibleTopInset === undefined ? {
            maxHeight: Math.max(0, Math.min(418, viewportSize.height - 18)),
            overflowY: "auto"
          } : undefined}
        >
          <div
            ref={listboxRef}
            id={`${idPrefix}-listbox`}
            className="canvas-overlap-candidate-menu__listbox"
            role="listbox"
            aria-label={ariaLabel}
            aria-activedescendant={`${idPrefix}-${candidates[activeIndex]?.id ?? ""}`}
            tabIndex={autoFocus ? 0 : undefined}
          >
            {optionRows}
          </div>
          <button
            type="button"
            className="canvas-overlap-candidate-menu__disclosure"
            data-reference-pick-disclosure="true"
            aria-expanded={disclosure.expanded}
            aria-controls={`${idPrefix}-listbox`}
            onPointerDown={(event) => {
              event.preventDefault();
              event.stopPropagation();
            }}
            onClick={() => {
              onFocusViewport();
              disclosure.onToggle();
            }}
          >
            {referencePickAffordance ? <ReferenceCandidateAffordance kind="disclosure" expanded={disclosure.expanded} /> : null}
            {disclosure.label}
          </button>
        </div>
      ) : optionRows}
    </CanvasMeasuredPopup>
  );
};
