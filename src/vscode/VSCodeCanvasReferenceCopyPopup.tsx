import { useCallback, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { candidateWheelDeltaFor } from "../components/canvasCandidateWheel";
import type { ScreenPoint } from "../components/DrawingCanvasHitTest";
import type { ViewportSize } from "../components/canvasViewport";
import { canvasReferenceCopyPopupFits } from "./useVSCodeCanvasReferenceCopy";
import type { CanvasReferenceCopyLeaf } from "./canvasReferenceCopy";
import { referencePickBrowseTree, visibleReferenceCopyRows } from "./referencePickCandidatePresentation";
import { referencePickAuthoredText, referencePickReferenceKey, referencePickSourceForReference } from "./referencePickProtocol";
import { activeBrowseRow, navigateReferencePickTree, referencePickPopupCanScroll, referencePickPopupForWheel } from "./referencePickTreeNavigation";
import { CANVAS_REFERENCE_COPY_ARRAY_KEY } from "./canvasReferenceCopyProtocol";
import { VSCodeReferencePickCandidateTree } from "./VSCodeReferencePickCandidateTree";

export const VSCodeCanvasReferenceCopyPopup = ({
  viewportSize, visibleTopInset, selectionAnchor, focusRef, restoreFocus, elementId, leaves, batchPreview, label, onChoose, onCancel
}: {
  viewportSize: ViewportSize;
  visibleTopInset: number;
  selectionAnchor?: ScreenPoint | null;
  focusRef: RefObject<HTMLDivElement | null>;
  restoreFocus: () => void;
  elementId: string;
  leaves: readonly CanvasReferenceCopyLeaf[];
  batchPreview?: { count: number; text: string };
  label: string;
  onChoose: (key: string) => void;
  onCancel: () => void;
}) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const tree = useMemo(() => {
    // Present the spelling already attached to this proof. The popup does
    // not recompile, infer owners from names, or change the confirmation key.
    const authored = leaves.some(leaf => {
      const property = leaf.kind === "numericProperty" ? leaf.property : undefined;
      const legacyText = referencePickSourceForReference(leaf.reference) + (property === undefined ? "" : `.${property}`);
      return leaf.sourceText === referencePickAuthoredText(leaf.reference, property, true) && leaf.sourceText !== legacyText;
    });
    return referencePickBrowseTree(leaves.map(leaf => ({
      candidateElementId: elementId, option: leaf.presentation
    })), authored ? true : undefined);
  }, [elementId, leaves]);
  const [state, setState] = useState<{ activeId?: string; expanded: ReadonlySet<string> }>(() => ({ expanded: new Set() }));
  const ja = document.documentElement.lang.startsWith("ja");
  const bodyLabel = ja ? "本体" : "Body";
  const standaloneCopy = useMemo(() => batchPreview && ({
    id: CANVAS_REFERENCE_COPY_ARRAY_KEY, text: batchPreview.text,
    heading: ja ? `${batchPreview.count}件の参照` : `${batchPreview.count} references`
  }), [batchPreview, ja]);
  const rows = useMemo(() => visibleReferenceCopyRows(tree, state.expanded, bodyLabel), [state.expanded, tree, bodyLabel]);
  const activeId = standaloneCopy?.id ?? activeBrowseRow(rows, state.activeId)?.node.id;
  const anchor = selectionAnchor && Number.isFinite(selectionAnchor.x) && Number.isFinite(selectionAnchor.y)
    ? {
        x: Math.min(viewportSize.width, Math.max(0, selectionAnchor.x)),
        y: Math.min(viewportSize.height, Math.max(visibleTopInset, selectionAnchor.y))
      }
    : { x: viewportSize.width / 2, y: visibleTopInset + (viewportSize.height - visibleTopInset) / 2 };
  const remainder = useRef(0);
  const navigate = useCallback((key: string | number, clickedId?: string) => {
    if (batchPreview) {
      if (key === "Enter" || (key === "click" && clickedId === CANVAS_REFERENCE_COPY_ARRAY_KEY)) {
        onChoose(CANVAS_REFERENCE_COPY_ARRAY_KEY);
      }
      return;
    }
    const result = navigateReferencePickTree(rows, state, key, clickedId);
    if (result?.kind === "navigate") setState(result.state);
    if (result?.kind === "activate") {
      const key = JSON.stringify([referencePickReferenceKey(result.node.hit.option.reference), result.node.property ?? null]);
      if (leaves.some(leaf => leaf.key === key)) onChoose(key);
    }
  }, [batchPreview, leaves, onChoose, rows, state]);

  const fits = canvasReferenceCopyPopupFits(viewportSize, visibleTopInset, batchPreview ? true : undefined);
  useLayoutEffect(() => {
    if (!fits || !activeId) onCancel();
  }, [activeId, fits, onCancel]);

  useLayoutEffect(() => {
    const viewport = focusRef.current ?? rootRef.current?.closest<HTMLElement>("[data-canvas-viewport]");
    if (!viewport) return;
    const keydown = (event: KeyboardEvent) => {
      const offset = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
      switch (event.key) {
        case "ArrowDown": case "ArrowUp": case "ArrowLeft": case "ArrowRight": case "Enter": case "Escape":
          event.preventDefault();
          event.stopImmediatePropagation();
          if (event.key === "Escape") onCancel();
          else navigate(offset || event.key);
      }
    };
    const pointerdown = (event: PointerEvent) => {
      if (event.target instanceof Node && rootRef.current?.contains(event.target)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onCancel();
    };
    const wheel = (event: WheelEvent) => {
      event.stopImmediatePropagation();
      const popup = referencePickPopupForWheel(event);
      if (popup && referencePickPopupCanScroll(popup, event)) return;
      event.preventDefault();
      if (!popup) return;
      const next = candidateWheelDeltaFor({
        remainder: remainder.current, deltaY: event.deltaY,
        deltaMode: event.deltaMode, viewportHeight: viewportSize.height
      });
      remainder.current = next.remainder;
      if (next.cycles) navigate(next.cycles);
    };
    viewport.addEventListener("keydown", keydown, true);
    viewport.addEventListener("pointerdown", pointerdown, true);
    viewport.addEventListener("wheel", wheel, { capture: true, passive: false });
    return () => {
      viewport.removeEventListener("keydown", keydown, true);
      viewport.removeEventListener("pointerdown", pointerdown, true);
      viewport.removeEventListener("wheel", wheel, true);
    };
  }, [focusRef, navigate, onCancel, viewportSize.height]);

  if (!activeId || !fits) return null;
  return (
    <div ref={rootRef} data-canvas-reference-copy-ui="true">
      <VSCodeReferencePickCandidateTree
        anchor={anchor}
        viewportSize={viewportSize}
        visibleTopInset={visibleTopInset}
        rows={rows}
        leafAffordance="copy"
        expanded={state.expanded}
        activeId={activeId}
        standaloneCopy={standaloneCopy}
        ariaLabel={label}
        detailFor={() => ""}
        onActivate={id => navigate("click", id)}
        onRestoreFocus={restoreFocus}
      />
    </div>
  );
};
