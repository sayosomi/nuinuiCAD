import { useCallback, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { candidateWheelDeltaFor } from "../components/canvasCandidateWheel";
import type { ScreenPoint } from "../components/DrawingCanvasHitTest";
import type { ViewportSize } from "../components/canvasViewport";
import { canvasReferenceArrayPreviewIsReadable, canvasReferenceCopyPopupFits } from "./useVSCodeCanvasReferenceCopy";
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
  const firstLinePresented = useRef(false);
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
    })), authored ? true : undefined, false);
  }, [elementId, leaves]);
  const [state, setState] = useState<{ activeId?: string; expanded: ReadonlySet<string> }>(() => ({ expanded: new Set() }));
  const ja = document.documentElement.lang.startsWith("ja");
  const bodyLabel = ja ? "本体" : "Body";
  const detailForLeaf = (leaf: CanvasReferenceCopyLeaf | undefined) => {
    const moduleScope = leaf?.moduleDefinitionScope;
    return moduleScope
      ? ja ? `${moduleScope} の定義内で使う参照（Module直下基準）` : `Use inside the definition of ${moduleScope} (Module body scope)`
      : leaf?.exampleTailScope
        ? ja ? "この Example 本体の末尾で使う参照" : "Use inside this Example (at the end of the Example body)"
        : "";
  };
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
        const owner = rootRef.current?.parentElement;
        if (!owner || !firstLinePresented.current || !canvasReferenceArrayPreviewIsReadable(owner, false)) {
          onCancel();
          return;
        }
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
  }, [batchPreview, leaves, onCancel, onChoose, rows, state]);

  const fits = canvasReferenceCopyPopupFits(viewportSize, visibleTopInset, batchPreview ? true : undefined);
  useLayoutEffect(() => {
    if (!fits || !activeId) onCancel();
  }, [activeId, fits, onCancel]);

  useLayoutEffect(() => {
    if (!fits || !batchPreview) return;
    const owner = rootRef.current?.parentElement;
    if (!owner) return;
    const observe = () => {
      if (!canvasReferenceArrayPreviewIsReadable(owner, !firstLinePresented.current)) {
        onCancel();
        return;
      }
      if (!firstLinePresented.current) {
        const viewport = focusRef.current ?? owner.closest("[data-canvas-viewport]");
        const active = document.activeElement;
        const tree = rootRef.current?.querySelector<HTMLElement>('[role="tree"]');
        if (!tree || (active !== document.body && active && !viewport?.contains(active))) {
          onCancel();
          return;
        }
        // The shared tree's mount effect may run before the measured popup
        // becomes visible. Only take focus once the first row can be read.
        tree.focus({ preventScroll: true });
        if (document.activeElement !== tree) {
          onCancel();
          return;
        }
        firstLinePresented.current = true;
        if (rootRef.current) rootRef.current.dataset.arrayPreviewPresented = "true";
      }
    };
    // The shared popup measures and exposes itself in a layout effect.
    // Inspect the resulting aperture before a key/click can confirm.
    const frame = window.requestAnimationFrame(observe);
    const popup = rootRef.current?.querySelector('[data-canvas-popup-bounded="true"]');
    const resize = popup && typeof ResizeObserver !== "undefined" ? new ResizeObserver(observe) : null;
    const label = popup?.querySelector('[role="treeitem"] > strong');
    if (popup) resize?.observe(popup);
    if (label) resize?.observe(label);
    return () => {
      window.cancelAnimationFrame(frame);
      resize?.disconnect();
    };
  }, [batchPreview, fits, focusRef, onCancel, viewportSize.height, viewportSize.width, visibleTopInset]);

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
    <div ref={rootRef} data-canvas-reference-copy-ui="true" data-canvas-reference-array={batchPreview ? "" : undefined}>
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
        detailFor={node => node.kind === "branch" ? "" : detailForLeaf(leaves.find(leaf =>
          leaf.key === JSON.stringify([referencePickReferenceKey(node.hit.option.reference), node.property ?? null])))}
        onActivate={id => navigate("click", id)}
        onRestoreFocus={restoreFocus}
      />
    </div>
  );
};
