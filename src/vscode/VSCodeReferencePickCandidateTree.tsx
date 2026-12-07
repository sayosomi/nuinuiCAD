import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ReferenceCandidateAffordance } from "../components/CanvasOverlapCandidateMenu";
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
  leafAffordance,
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
  leafAffordance?: "copy" | "pick";
  detailFor: (node: ReferencePickBrowseRow["node"]) => string;
  onActivate: (id: string) => void;
  onRestoreFocus: () => void;
}) => {
  const idPrefix = useId();
  const treeRef = useRef<HTMLDivElement>(null);
  const [popupMeasurementRevision, setPopupMeasurementRevision] = useState(0);
  const activeIndex = rows.findIndex(({ node }) => node.id === activeId);
  const itemId = (index: number) => `${idPrefix}-${index}`;
  const measurementKey = JSON.stringify(rows.map(({ node, heading }) => [node.id, node.label, heading?.label, detailFor(node)]));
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

  const groups: { heading: NonNullable<ReferencePickBrowseRow["heading"]>; items: { row: ReferencePickBrowseRow; index: number }[] }[] = [];
  rows.forEach((row, index) => {
    if (!row.heading) return;
    const previous = groups.at(-1);
    if (previous?.heading.id === row.heading.id) previous.items.push({ row, index });
    else groups.push({ heading: row.heading, items: [{ row, index }] });
  });

  const renderRow = ({ node, level, position, siblingCount }: ReferencePickBrowseRow, index: number) => {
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
          {isExpanded !== undefined ? <ReferenceCandidateAffordance kind="disclosure" expanded={isExpanded} legacyText={!leafAffordance} />
            : leafAffordance ? <ReferenceCandidateAffordance kind={leafAffordance} /> : null}
          {node.label}
        </strong>
        {detail ? <small id={detailId}>{detail}</small> : null}
      </button>
    );
  };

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
        {rows[0]?.heading ? groups.map(({ heading, items }, index) => {
          const headingId = `${idPrefix}-heading-${index}`;
          return (
            <div role="group" aria-labelledby={headingId} key={heading.id}>
              <div role="heading" aria-level={3} id={headingId} className="canvas-reference-copy-heading">
                {heading.label}
              </div>
              {items.map(({ row, index }) => renderRow(row, index))}
            </div>
          );
        }) : rows.map(renderRow)}
      </div>
    </CanvasMeasuredPopup>
  );
};
