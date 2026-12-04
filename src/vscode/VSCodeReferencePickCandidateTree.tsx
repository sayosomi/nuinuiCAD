import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { CanvasMeasuredPopup } from "../components/CanvasMeasuredPopup";
import { CANVAS_POPUP_MARGIN_PX } from "../components/canvasPopupPlacement";
import type { ScreenPoint } from "../components/DrawingCanvasHitTest";
import type { ViewportSize } from "../components/canvasViewport";
import type { ReferencePickBrowseRow } from "./referencePickCandidatePresentation";

export const VSCodeReferencePickCandidateTree = ({
  anchor,
  viewportSize,
  visibleTopInset,
  rows,
  expanded,
  activeId,
  ariaLabel,
  detailFor,
  onActivate,
  onRestoreFocus
}: {
  anchor: ScreenPoint;
  viewportSize: ViewportSize;
  visibleTopInset?: number;
  rows: readonly ReferencePickBrowseRow[];
  expanded: ReadonlySet<string>;
  activeId: string;
  ariaLabel: string;
  detailFor: (node: ReferencePickBrowseRow["node"]) => string;
  onActivate: (id: string) => void;
  onRestoreFocus: () => void;
}) => {
  const idPrefix = useId();
  const treeRef = useRef<HTMLDivElement>(null);
  const [popupMeasurementRevision, setPopupMeasurementRevision] = useState(0);
  const activeIndex = rows.findIndex(({ node }) => node.id === activeId);
  const itemId = (index: number) => `${idPrefix}-${index}`;
  const measurementKey = JSON.stringify(rows.map(({ node }) => [node.id, node.label, detailFor(node)]));
  const onPopupMeasured = useCallback(() => {
    setPopupMeasurementRevision((revision) => revision + 1);
  }, []);

  useEffect(() => {
    treeRef.current?.focus({ preventScroll: true });
  }, []);
  useLayoutEffect(() => {
    const tree = treeRef.current;
    return () => {
      if (document.activeElement === tree) onRestoreFocus();
    };
  }, [onRestoreFocus]);
  useLayoutEffect(() => {
    const tree = treeRef.current;
    const row = tree?.querySelector<HTMLElement>('[aria-selected="true"]');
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
  }, [activeId, activeIndex, measurementKey, popupMeasurementRevision, viewportSize.height, viewportSize.width, visibleTopInset]);

  return (
    <CanvasMeasuredPopup
      className="canvas-overlap-candidate-menu reference-pick-candidate-tree"
      pointer={anchor}
      viewportSize={viewportSize}
      visibleTopInset={visibleTopInset}
      measurementKey={measurementKey}
      onMeasuredSizeChange={visibleTopInset === undefined ? undefined : onPopupMeasured}
      onPointerDown={event => event.stopPropagation()}
    >
      <div
        ref={treeRef}
        className="canvas-overlap-candidate-menu__contents"
        role="tree"
        aria-label={ariaLabel}
        aria-activedescendant={itemId(activeIndex)}
        tabIndex={0}
        style={visibleTopInset === undefined
          ? { maxHeight: Math.max(0, Math.min(418, viewportSize.height - 2 * CANVAS_POPUP_MARGIN_PX - 2)) }
          : undefined}
      >
        {rows.map(({ node, level, position, siblingCount }, index) => {
          const isExpanded = node.kind === "branch" ? expanded.has(node.id) : undefined;
          const active = node.id === activeId;
          const detail = detailFor(node);
          const id = itemId(index);
          const labelId = `${id}-label`;
          const detailId = `${id}-detail`;
          return (
            <button
              key={node.id}
              id={id}
              aria-labelledby={detail ? `${labelId} ${detailId}` : labelId}
              type="button"
              role="treeitem"
              tabIndex={-1}
              aria-level={level}
              aria-posinset={position}
              aria-setsize={siblingCount}
              aria-expanded={isExpanded}
              aria-selected={active}
              className={active ? "is-active" : undefined}
              style={{ paddingInlineStart: 8 + Math.min(level - 1, 4) * 10 }}
              onPointerDown={event => event.preventDefault()}
              onClick={() => {
                treeRef.current?.focus({ preventScroll: true });
                onActivate(node.id);
              }}
            >
              <strong id={labelId}>
                {isExpanded !== undefined ? <span aria-hidden="true">{isExpanded ? "▾ " : "▸ "}</span> : null}
                {node.label}
              </strong>
              {detail ? <small id={detailId}>{detail}</small> : null}
            </button>
          );
        })}
      </div>
    </CanvasMeasuredPopup>
  );
};
