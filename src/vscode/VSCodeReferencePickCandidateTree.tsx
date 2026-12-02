import { useEffect, useId, useLayoutEffect, useRef } from "react";
import { CanvasMeasuredPopup } from "../components/CanvasMeasuredPopup";
import { CANVAS_POPUP_MARGIN_PX } from "../components/canvasPopupPlacement";
import type { ScreenPoint } from "../components/DrawingCanvasHitTest";
import type { ViewportSize } from "../components/canvasViewport";
import type { ReferencePickBrowseRow } from "./referencePickCandidatePresentation";

export const VSCodeReferencePickCandidateTree = ({
  anchor,
  viewportSize,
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
  const activeIndex = rows.findIndex(({ node }) => node.id === activeId);
  const itemId = (index: number) => `${idPrefix}-${index}`;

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
    treeRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: "nearest" });
  }, [activeId, activeIndex]);

  return (
    <CanvasMeasuredPopup
      className="canvas-overlap-candidate-menu reference-pick-candidate-tree"
      pointer={anchor}
      viewportSize={viewportSize}
      measurementKey={JSON.stringify(rows.map(({ node }) => [node.id, node.label, detailFor(node)]))}
      onPointerDown={event => event.stopPropagation()}
    >
      <div
        ref={treeRef}
        className="canvas-overlap-candidate-menu__contents"
        role="tree"
        aria-label={ariaLabel}
        aria-activedescendant={itemId(activeIndex)}
        tabIndex={0}
        style={{ maxHeight: Math.max(0, Math.min(418, viewportSize.height - 2 * CANVAS_POPUP_MARGIN_PX - 2)) }}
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
