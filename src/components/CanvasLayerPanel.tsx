import {canToggleCanvasLayerView, type CanvasLayerRow, type CanvasNamedLayerGroup} from "../model/canvasLayerPresentation";
import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

type LayerContextTarget = { kind: "layer"; layer: CanvasLayerRow } | { kind: "name"; group: CanvasNamedLayerGroup };
type LayerContextMenu = LayerContextTarget & { anchor: HTMLElement; restoreFocus: HTMLElement };
type LayerNamePreview = { label: string; description?: string; anchor: HTMLElement };

type CanvasLayerPanelPosition = { left: number; top: number };
type CanvasLayerPanelSize = { width: number; height: number };
type CanvasLayerPanelRect = CanvasLayerPanelPosition & { right: number; bottom: number };
type CanvasLayerPanelDrag = {
  pointerId: number;
  startClientX: number;
  startClientY: number;
  startPosition: CanvasLayerPanelPosition;
};
type LayerMouseGesture = {
  control: HTMLInputElement;
  pointerId: number;
  fromLabel: boolean;
  x: number;
  y: number;
  phase: "down" | "released" | "cancelled";
};
type LayerLabelActivation = {
  label: HTMLLabelElement;
  control: HTMLInputElement;
  viewport: Element;
  origin: PointerEvent;
  cancelled: boolean;
};
const layerLabelFor = (target: EventTarget | null): HTMLLabelElement | null =>
  target instanceof Element ? target.closest("label") : null;
const layerControlFor = (target: EventTarget | null): HTMLInputElement | null => {
  const control = layerLabelFor(target)?.control;
  return control instanceof HTMLInputElement && control.type === "checkbox" ? control : null;
};

type CanvasLayerPanelLayout = {
  viewport: CanvasLayerPanelSize;
  panel: CanvasLayerPanelSize;
  origin: CanvasLayerPanelPosition;
};

const INITIAL_POSITION: CanvasLayerPanelPosition = { left: 12, top: 12 };
const VIEWPORT_GUTTER = 4;
const RIBBON_CLEARANCE = 8;

const rectFor = (element: HTMLElement): DOMRect => element.getBoundingClientRect();

const placeLayerOverlay = (anchor: HTMLElement, overlay: HTMLElement, viewport: Window): boolean => {
  if (!anchor.isConnected || anchor.closest("[hidden]") || anchor.closest("details")?.open === false) return false;
  const rect = rectFor(anchor);
  const clip = anchor.closest(".canvas-layer-list")?.getBoundingClientRect();
  if (clip && clip.height > 0 && (rect.bottom <= clip.top || rect.top >= clip.bottom)) return false;
  const { width, height } = rectFor(overlay);
  overlay.style.left = `${Math.max(4, Math.min(rect.left, viewport.innerWidth - width - 4))}px`;
  overlay.style.top = `${Math.max(4, rect.bottom + height <= viewport.innerHeight - 4
    ? rect.bottom : Math.min(rect.top - height, viewport.innerHeight - height - 4))}px`;
  return true;
};

const ribbonSuppressedForReferencePickPopup = (element: HTMLElement): boolean => {
  const viewport = element.closest<HTMLElement>(".canvas-viewport");
  return Boolean(
    element.closest(".command-ribbon-layer") &&
    viewport?.querySelector('[data-reference-pick-ui="true"] > .canvas-overlap-candidate-menu')
  );
};

const layoutFor = (panel: HTMLFieldSetElement, viewport: HTMLElement): CanvasLayerPanelLayout => {
  const viewportRect = rectFor(viewport);
  const panelRect = rectFor(panel);
  return {
    viewport: {
      width: viewport.clientWidth || viewportRect.width,
      height: viewport.clientHeight || viewportRect.height
    },
    panel: {
      width: panelRect.width || panel.offsetWidth,
      height: panelRect.height || panel.offsetHeight
    },
    origin: {
      left: viewportRect.left + viewport.clientLeft,
      top: viewportRect.top + viewport.clientTop
    }
  };
};

const clampPosition = (
  next: CanvasLayerPanelPosition,
  layout: CanvasLayerPanelLayout,
  minimumTop = VIEWPORT_GUTTER
): CanvasLayerPanelPosition => {
  const minLeft = VIEWPORT_GUTTER;
  const maxLeft = Math.max(minLeft, layout.viewport.width - layout.panel.width - VIEWPORT_GUTTER);
  const maxTop = Math.max(VIEWPORT_GUTTER, layout.viewport.height - layout.panel.height - VIEWPORT_GUTTER);
  const minTop = Math.min(Math.max(VIEWPORT_GUTTER, minimumTop), maxTop);
  return {
    left: Math.min(Math.max(minLeft, next.left), maxLeft),
    top: Math.min(Math.max(minTop, next.top), maxTop)
  };
};

const visibleElement = (element: HTMLElement): boolean => {
  let current: HTMLElement | null = element;
  while (current) {
    const style = window.getComputedStyle(current);
    const referencePickRibbonSuppression = ribbonSuppressedForReferencePickPopup(current);
    if (
      style.display === "none" ||
      (style.visibility === "hidden" && !referencePickRibbonSuppression) ||
      style.visibility === "collapse" ||
      Number.parseFloat(style.opacity) === 0 ||
      current.hidden ||
      current.getAttribute("aria-hidden") === "true"
    ) return false;
    current = current.parentElement;
  }
  return true;
};

const ribbonRectsFor = (
  viewport: HTMLElement,
  origin: CanvasLayerPanelPosition
): CanvasLayerPanelRect[] => {
  const layer = viewport.querySelector<HTMLElement>(".command-ribbon-layer");
  if (!layer) return [];
  const rectangles: CanvasLayerPanelRect[] = [];
  for (const child of Array.from(layer.children)) {
    if (!(child instanceof HTMLElement) || child.tagName !== "DIV") continue;
    const ribbon = child.firstElementChild;
    if (!(ribbon instanceof HTMLElement) || !ribbon.classList.contains("command-ribbon") || ribbon.childElementCount === 0) continue;
    if (!visibleElement(child) || !visibleElement(ribbon)) continue;
    const rect = rectFor(child);
    const width = rect.width || rect.right - rect.left;
    const height = rect.height || rect.bottom - rect.top;
    if (!(Number.isFinite(width) && Number.isFinite(height)) || width <= 0 || height <= 0) continue;
    rectangles.push({
      left: rect.left - origin.left,
      top: rect.top - origin.top,
      right: rect.right - origin.left,
      bottom: rect.bottom - origin.top
    });
  }
  return rectangles.sort((a, b) => a.top - b.top || a.left - b.left || a.bottom - b.bottom || a.right - b.right);
};

const intersectionArea = (panel: CanvasLayerPanelPosition, panelSize: CanvasLayerPanelSize, obstacle: CanvasLayerPanelRect): number => {
  const width = Math.max(0, Math.min(panel.left + panelSize.width, obstacle.right) - Math.max(panel.left, obstacle.left));
  const height = Math.max(0, Math.min(panel.top + panelSize.height, obstacle.bottom) - Math.max(panel.top, obstacle.top));
  return width * height;
};

const initialPositionFor = (
  layout: CanvasLayerPanelLayout,
  ribbonRects: CanvasLayerPanelRect[],
  topInset: number
): CanvasLayerPanelPosition => {
  const minimumTop = Math.max(VIEWPORT_GUTTER, topInset + VIEWPORT_GUTTER);
  const bounds = clampPosition({ left: 0, top: minimumTop }, layout, minimumTop);
  const maxLeft = Math.max(VIEWPORT_GUTTER, layout.viewport.width - layout.panel.width - VIEWPORT_GUTTER);
  const maxTop = Math.max(VIEWPORT_GUTTER, layout.viewport.height - layout.panel.height - VIEWPORT_GUTTER);
  const obstacles = ribbonRects.map((rect) => ({
    left: rect.left - RIBBON_CLEARANCE,
    top: rect.top - RIBBON_CLEARANCE,
    right: rect.right + RIBBON_CLEARANCE,
    bottom: rect.bottom + RIBBON_CLEARANCE
  }));
  const candidates: CanvasLayerPanelPosition[] = [];
  const addCandidate = (next: CanvasLayerPanelPosition) => {
    if (!(Number.isFinite(next.left) && Number.isFinite(next.top))) return;
    const bounded = clampPosition(next, layout, minimumTop);
    if (candidates.some((candidate) => candidate.left === bounded.left && candidate.top === bounded.top)) return;
    candidates.push(bounded);
  };

  // Keep a stable preference: upper-right first, then positions directly around
  // each measured ribbon, then the remaining critical viewport positions.
  addCandidate({ left: maxLeft, top: bounds.top });
  for (const obstacle of obstacles) {
    addCandidate({ left: obstacle.right - layout.panel.width, top: obstacle.bottom });
    addCandidate({ left: obstacle.right, top: obstacle.top });
    addCandidate({ left: obstacle.left - layout.panel.width, top: obstacle.top });
    addCandidate({ left: obstacle.right - layout.panel.width, top: obstacle.top - layout.panel.height });
  }
  addCandidate({ left: VIEWPORT_GUTTER, top: bounds.top });
  addCandidate({ left: maxLeft, top: maxTop });
  addCandidate({ left: VIEWPORT_GUTTER, top: maxTop });

  // These rectangle-edge combinations include the breakpoints of the overlap
  // area function, so the fallback can choose the true minimum among in-bounds
  // placements when no collision-free placement fits.
  const leftPositions = new Set([VIEWPORT_GUTTER, maxLeft]);
  const topPositions = new Set([bounds.top, maxTop]);
  for (const obstacle of obstacles) {
    leftPositions.add(clampPosition({ left: obstacle.left - layout.panel.width, top: bounds.top }, layout, minimumTop).left);
    leftPositions.add(clampPosition({ left: obstacle.right, top: bounds.top }, layout, minimumTop).left);
    topPositions.add(clampPosition({ left: VIEWPORT_GUTTER, top: obstacle.top - layout.panel.height }, layout, minimumTop).top);
    topPositions.add(clampPosition({ left: VIEWPORT_GUTTER, top: obstacle.bottom }, layout, minimumTop).top);
  }
  const gridCandidates = Array.from(topPositions)
    .sort((a, b) => a - b)
    .flatMap((top) => Array.from(leftPositions).sort((a, b) => b - a).map((left) => ({ left, top })));
  for (const candidate of gridCandidates) addCandidate(candidate);

  let best = candidates[0] ?? clampPosition(INITIAL_POSITION, layout, minimumTop);
  let bestOverlap = Number.POSITIVE_INFINITY;
  for (const candidate of candidates) {
    const overlap = obstacles.reduce((total, obstacle) => total + intersectionArea(candidate, layout.panel, obstacle), 0);
    if (overlap === 0) return candidate;
    if (overlap < bestOverlap) {
      best = candidate;
      bestOverlap = overlap;
    }
  }
  return best;
};

const LayersGlyph = () => <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16"
  fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round">
  <path d="M8 2 14 5.5 8 9 2 5.5 8 2ZM2 8.5l6 3.5 6-3.5M2 11.5l6 3.5 6-3.5" />
</svg>;

const LayerImpactInfo = ({ name, ja, onDefinition, viewOnly = false }: {
  name: string; ja: boolean; onDefinition?: () => void; viewOnly?: boolean;
}) => {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const definition = useRef<HTMLButtonElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const restoringFocus = useRef(false);
  const [open, setOpen] = useState(false);

  const cancelDismiss = () => window.clearTimeout(timer.current);
  const show = () => {
    cancelDismiss();
    if (!restoringFocus.current) setOpen(true);
  };
  const dismiss = (restore = false) => {
    cancelDismiss();
    if (restore) {
      restoringFocus.current = true;
      trigger.current?.focus();
      restoringFocus.current = false;
    }
    setOpen(false);
  };
  const contains = (target: EventTarget | null) => target instanceof Node &&
    (trigger.current?.contains(target) || popover.current?.contains(target));
  const deferDismiss = () => {
    cancelDismiss();
    timer.current = window.setTimeout(() => {
      if (!contains(document.activeElement)) setOpen(false);
    }, 120);
  };

  useLayoutEffect(() => () => window.clearTimeout(timer.current), []);
  useLayoutEffect(() => {
    const button = trigger.current, card = popover.current;
    if (!open || !button || !card) return;
    const place = () => {
      const anchor = button.getBoundingClientRect();
      const list = button.closest(".canvas-layer-list");
      const clip = list?.getBoundingClientRect();
      if (clip && clip.height > 0 && (anchor.bottom <= clip.top || anchor.top >= clip.bottom)) {
        setOpen(false);
        return;
      }
      const { width, height } = card.getBoundingClientRect();
      card.style.left = `${Math.max(4, Math.min(anchor.left, window.innerWidth - width - 4))}px`;
      card.style.top = `${Math.max(4, anchor.bottom + height <= window.innerHeight - 4
        ? anchor.bottom : Math.min(anchor.top - height, window.innerHeight - height - 4))}px`;
    };
    const outside = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || (!button.contains(event.target) && !card.contains(event.target))) {
        setOpen(false);
      }
    };
    const escapeOutside = (event: KeyboardEvent) => {
      if (event.key === "Escape" && (!(event.target instanceof Node) ||
          (!button.contains(event.target) && !card.contains(event.target)))) setOpen(false);
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", escapeOutside, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", escapeOutside, true);
    };
  }, [open]);

  return <>
    <button ref={trigger} type="button" className="canvas-layer-impact-trigger"
      aria-label={ja ? `${name} の影響` : `Impact of ${name}`}
      aria-expanded={open} aria-controls={open ? id : undefined}
      aria-describedby={open ? `${id}-description` : undefined}
      onFocus={show} onBlur={event => { if (!contains(event.relatedTarget)) dismiss(); }}
      onPointerEnter={show} onPointerLeave={deferDismiss}
      onClick={show}
      onKeyDown={event => {
        if (event.key === "Escape" && open) {
          event.preventDefault();
          event.stopPropagation();
          dismiss();
        } else if (event.key === "Tab" && !event.shiftKey && open && onDefinition && definition.current) {
          event.preventDefault();
          definition.current.focus();
        }
      }}>ⓘ</button>
    {open && createPortal(<div ref={popover} id={id} role="group"
      aria-label={ja ? `${name} の影響` : `Impact of ${name}`} className="canvas-layer-impact-popover"
      onPointerEnter={show} onPointerLeave={deferDismiss}
      onBlur={event => { if (!contains(event.relatedTarget)) dismiss(); }}
      onKeyDown={event => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          dismiss(true);
        } else if (event.key === "Tab") {
          if (event.shiftKey) event.preventDefault();
          dismiss(true);
        }
      }}>
      <p id={`${id}-description`}>{viewOnly
        ? (ja ? `Sourceで ${name} を編集すると図形や出力にも影響することがあります。Canvasの表示切替ではSourceを変更しません。`
          : `Editing ${name} in Source may affect geometry and output. Canvas visibility does not change Source.`)
        : ja ? `${name} の変更は、Layer表示以外にも影響する可能性があります。`
          : `Changing ${name} may also affect geometry and output.`}</p>
      <button ref={definition} type="button" disabled={!onDefinition}
        onClick={() => { if (onDefinition) { dismiss(); onDefinition(); } }}>
        {ja ? "定義へ移動" : "Go to Definition"}
      </button>
    </div>, document.body)}
  </>;
};

export const CanvasLayerPanel = ({
  layers,
  namedGroups,
  hiddenLayerIds,
  onToggle,
  onResetToModuleDefault,
  onGroupToggle,
  onNamedToggle,
  onNamedReset,
  onGroupDefinition,
  onLayerDefinition,
  onLayerAssignment,
  canRequestLayerNavigation,
  sourceEdits = false,
  viewOnly = false,
  sourceEditsDisabled = false,
  onMouseToggleComplete,
  topInset = 0
}: {
  layers: readonly CanvasLayerRow[];
  namedGroups?: readonly CanvasNamedLayerGroup[];
  hiddenLayerIds: ReadonlySet<string>;
  onToggle: (layerId: string) => void;
  onResetToModuleDefault?: (layerId: string) => void;
  onGroupToggle?: (layers: readonly CanvasLayerRow[]) => void;
  onNamedToggle?: (name: string) => void;
  onNamedReset?: (name: string) => void;
  onGroupDefinition?: (bindingId: string) => void;
  onLayerDefinition?: (group: CanvasNamedLayerGroup | CanvasLayerRow) => void;
  onLayerAssignment?: (group: CanvasNamedLayerGroup | CanvasLayerRow) => void;
  canRequestLayerNavigation?: (target: CanvasNamedLayerGroup | CanvasLayerRow, kind: 'definition' | 'assignment') => boolean;
  sourceEdits?: boolean;
  viewOnly?: boolean;
  sourceEditsDisabled?: boolean;
  onMouseToggleComplete?: (control: HTMLInputElement) => void;
  topInset?: number;
}) => {
  const panelRef = useRef<HTMLFieldSetElement>(null);
  const dragRef = useRef<CanvasLayerPanelDrag | null>(null);
  const layerMouse = useRef<LayerMouseGesture | null>(null);
  const mouseToggle = useRef<{ control: HTMLInputElement; click: MouseEvent } | null>(null);
  const labelActivation = useRef<LayerLabelActivation | null>(null);
  const manualPositionRef = useRef<CanvasLayerPanelPosition | null>(null);
  const [position, setPosition] = useState(INITIAL_POSITION);
  const panelId = useId();
  const [panelExpanded, setPanelExpanded] = useState(true);
  const [expandedNames, setExpandedNames] = useState<ReadonlySet<string>>(() => new Set());
  const [contextMenu, setContextMenu] = useState<LayerContextMenu | null>(null);
  const [focusedName, setFocusedName] = useState<LayerNamePreview | null>(null);
  const [hoveredName, setHoveredName] = useState<LayerNamePreview | null>(null);
  const namePreview = hoveredName ?? focusedName;
  const namePreviewRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const actionRef = useRef<HTMLButtonElement>(null);
  const namedMode = sourceEdits && namedGroups !== undefined;
  const namedSettingFor = (name: string) => namedGroups?.find(group => group.name === name)?.setting;
  const canReset = (target: LayerContextTarget) => {
    if (!sourceEdits || sourceEditsDisabled || !panelExpanded) return false;
    if (viewOnly) return target.kind === "name"
      ? namedMode && !!onNamedReset && namedGroups.includes(target.group) && target.group.rows.some(row => row.hasViewOverride)
      : !!onResetToModuleDefault && layers.includes(target.layer) && canToggleCanvasLayerView(target.layer) && target.layer.hasViewOverride === true;
    if (target.kind === "name") return namedMode && !!onNamedReset && target.group.setting !== undefined &&
      namedSettingFor(target.group.name) === target.group.setting;
    const { layer } = target;
    return !!onResetToModuleDefault && layers.includes(layer) && namedSettingFor(layer.name) === undefined &&
      !layer.sourceReadOnly && layer.sourceVisible !== null && layer.hasPublicOverride && layer.sourceTarget?.kind === "public";
  };
  const canNavigate = (target: LayerContextTarget) => namedMode && panelExpanded && !!onLayerDefinition &&
    (target.kind === "name" ? namedGroups.includes(target.group) && (canRequestLayerNavigation?.(target.group,"definition")??target.group.rows.some(row => row.definition))
      : layers.includes(target.layer) && (canRequestLayerNavigation?.(target.layer,"definition")??!!target.layer.definition));
  const canNavigateAssignment = (target: LayerContextTarget) => namedMode && panelExpanded && !!onLayerAssignment &&
    (target.kind === "name" ? namedGroups.includes(target.group) && (canRequestLayerNavigation?.(target.group,"assignment")??target.group.rows.some(row => row.assignmentSites?.length))
      : layers.includes(target.layer) && (canRequestLayerNavigation?.(target.layer,"assignment")??!!target.layer.assignmentSites?.length));
  const hasActions = (target: LayerContextTarget) => canNavigate(target) || canNavigateAssignment(target) || canReset(target);
  const currentMenu = contextMenu && hasActions(contextMenu) && !contextMenu.anchor.closest("[hidden]") ? contextMenu : null;
  const closeMenu = (menu: LayerContextMenu, restore: boolean) => {
    setContextMenu(null);
    if (restore && menu.restoreFocus.isConnected) menu.restoreFocus.focus({ preventScroll: true });
  };
  // Retire the opened row on projection replacement or lost edit authority.
  // Merely hiding the menu would let it reappear when authority returns.
  if (contextMenu && !currentMenu) setContextMenu(null);
  useLayoutEffect(() => {
    const card = menuRef.current;
    if (!currentMenu || !card) return;
    const { anchor } = currentMenu;
    const owner = anchor.ownerDocument;
    const win = owner.defaultView;
    if (!win) return;
    const place = () => {
      if (!placeLayerOverlay(anchor, card, win)) setContextMenu(null);
    };
    place();
    actionRef.current?.focus({ preventScroll: true });
    owner.addEventListener("toggle", place, true);
    win.addEventListener("resize", place);
    win.addEventListener("scroll", place, true);
    return () => {
      owner.removeEventListener("toggle", place, true);
      win.removeEventListener("resize", place);
      win.removeEventListener("scroll", place, true);
    };
  }, [currentMenu]);
  useLayoutEffect(() => {
    const popover = namePreviewRef.current;
    if (!namePreview || !popover || currentMenu) return;
    const { anchor } = namePreview;
    const owner = anchor.ownerDocument;
    const win = owner.defaultView;
    if (!win) return;
    const place = () => {
      // Keep observing the active name even while it fits, so a narrower
      // split can reveal it without another focus or pointer event.
      popover.hidden = (!namePreview.description && anchor.scrollWidth <= anchor.clientWidth) ||
        anchor.textContent !== namePreview.label || anchor.dataset.layerDescription !== namePreview.description;
      if (!popover.hidden && !placeLayerOverlay(anchor, popover, win)) popover.hidden = true;
    };
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    observer?.observe(anchor);
    place();
    owner.addEventListener("toggle", place, true);
    win.addEventListener("resize", place);
    win.addEventListener("scroll", place, true);
    return () => {
      observer?.disconnect();
      owner.removeEventListener("toggle", place, true);
      win.removeEventListener("resize", place);
      win.removeEventListener("scroll", place, true);
    };
  }, [namePreview, currentMenu, layers, namedGroups]);
  const safeTopInset = Number.isFinite(topInset) ? Math.max(0, topInset) : 0;

  useLayoutEffect(() => {
    const panel = panelRef.current;
    const viewport = panel?.closest<HTMLElement>(".canvas-viewport");
    if (!panel || !viewport) return undefined;

    const measureAndPlace = () => {
      const layout = layoutFor(panel, viewport);
      const measuredRibbons = ribbonRectsFor(viewport, layout.origin);
      if (manualPositionRef.current) {
        // Keep the user's placement through a transient mode chrome inset.
        // Real viewport resizing still clamps that placement as before.
        const preferred = clampPosition(manualPositionRef.current, layout);
        manualPositionRef.current = preferred;
        const next = clampPosition(preferred, layout, safeTopInset + VIEWPORT_GUTTER);
        setPosition((current) => current.left === next.left && current.top === next.top ? current : next);
        return;
      }
      const next = initialPositionFor(layout, measuredRibbons, safeTopInset);
      setPosition((current) => current.left === next.left && current.top === next.top ? current : next);
    };

    const resizeObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measureAndPlace);
    const layerObserver = typeof MutationObserver === "undefined" ? null : new MutationObserver(() => {
      observeRibbonContainers();
      measureAndPlace();
    });
    const viewportObserver = typeof MutationObserver === "undefined" ? null : new MutationObserver(() => {
      syncRibbonLayer();
      measureAndPlace();
    });
    let ribbonLayer: HTMLElement | null = null;
    const observedRibbonContainers = new Set<Element>();

    const observeRibbonContainers = () => {
      for (const observed of Array.from(observedRibbonContainers)) {
        if (observed.parentElement === ribbonLayer) continue;
        resizeObserver?.unobserve(observed);
        observedRibbonContainers.delete(observed);
      }
      for (const child of Array.from(ribbonLayer?.children ?? [])) {
        if (!(child instanceof HTMLElement) || child.tagName !== "DIV" || observedRibbonContainers.has(child)) continue;
        observedRibbonContainers.add(child);
        resizeObserver?.observe(child);
      }
    };

    const syncRibbonLayer = () => {
      const nextLayer = viewport.querySelector<HTMLElement>(".command-ribbon-layer");
      if (nextLayer !== ribbonLayer) {
        layerObserver?.disconnect();
        for (const observed of observedRibbonContainers) resizeObserver?.unobserve(observed);
        observedRibbonContainers.clear();
        ribbonLayer = nextLayer;
        if (ribbonLayer) {
          layerObserver?.observe(ribbonLayer, {
            attributes: true,
            attributeFilter: ["aria-hidden", "class", "hidden", "style"],
            childList: true,
            subtree: true
          });
        }
      }
      observeRibbonContainers();
    };

    resizeObserver?.observe(viewport);
    resizeObserver?.observe(panel);
    viewportObserver?.observe(viewport, { childList: true });
    syncRibbonLayer();
    window.addEventListener("resize", measureAndPlace);
    measureAndPlace();

    let initialFrame: number | null = null;
    if (typeof window.requestAnimationFrame === "function") {
      initialFrame = window.requestAnimationFrame(() => {
        initialFrame = null;
        measureAndPlace();
      });
    }

    return () => {
      window.removeEventListener("resize", measureAndPlace);
      resizeObserver?.disconnect();
      layerObserver?.disconnect();
      viewportObserver?.disconnect();
      if (initialFrame !== null) window.cancelAnimationFrame(initialFrame);
    };
  }, [safeTopInset]);

  const observesMouseCompletion = onMouseToggleComplete !== undefined;
  useLayoutEffect(() => {
    const owner = panelRef.current?.ownerDocument;
    if (!owner || !observesMouseCompletion) return;
    const cancelPending = () => {
      const pending = labelActivation.current;
      if (!pending) return;
      pending.cancelled = true;
      // If this happens in a later listener of the originating click, cancel
      // its native label default before it can move the newly claimed focus.
      // This never focuses an element or cancels the intervening event.
      if (pending.origin.eventPhase !== Event.NONE) pending.origin.preventDefault();
    };
    const abandonPending = () => {
      cancelPending();
      labelActivation.current = null;
    };
    const observeFocus = (event: FocusEvent) => {
      const pending = labelActivation.current;
      if (pending && event.target !== pending.viewport && event.target !== pending.control) cancelPending();
    };
    const observeClick = (event: MouseEvent) => {
      const pending = labelActivation.current;
      if (pending && event.target !== pending.control) abandonPending();
    };
    owner.addEventListener("focusin", observeFocus, true);
    owner.addEventListener("click", observeClick, true);
    owner.addEventListener("keydown", abandonPending, true);
    owner.addEventListener("pointerdown", abandonPending, true);
    owner.defaultView?.addEventListener("blur", cancelPending);
    return () => {
      abandonPending();
      owner.removeEventListener("focusin", observeFocus, true);
      owner.removeEventListener("click", observeClick, true);
      owner.removeEventListener("keydown", abandonPending, true);
      owner.removeEventListener("pointerdown", abandonPending, true);
      owner.defaultView?.removeEventListener("blur", cancelPending);
    };
  }, [observesMouseCompletion]);

  const beginDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    if (event.button !== 0 || !event.isPrimary) return;
    manualPositionRef.current ??= position;
    dragRef.current = {
      pointerId: event.pointerId,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startPosition: position
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const movePanel = (event: ReactPointerEvent<HTMLFieldSetElement>) => {
    event.stopPropagation();
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const panel = panelRef.current;
    const viewport = panel?.closest<HTMLElement>(".canvas-viewport");
    if (!panel || !viewport) return;
    const next = clampPosition({
      left: drag.startPosition.left + event.clientX - drag.startClientX,
      top: drag.startPosition.top + event.clientY - drag.startClientY
    }, layoutFor(panel, viewport), safeTopInset + VIEWPORT_GUTTER);
    manualPositionRef.current = next;
    setPosition(next);
  };

  const endDrag = (event: ReactPointerEvent<HTMLFieldSetElement>) => {
    event.stopPropagation();
    if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null;
  };

  const cancelLayerMouse = () => {
    if (layerMouse.current) layerMouse.current.phase = "cancelled";
    mouseToggle.current = null;
    labelActivation.current = null;
  };
  const startLayerMouse = (event: ReactPointerEvent<HTMLFieldSetElement>) => {
    mouseToggle.current = null;
    labelActivation.current = null;
    const control = layerControlFor(event.target);
    layerMouse.current = onMouseToggleComplete && control && event.isPrimary &&
      event.pointerType === "mouse" && event.button === 0
      ? {
          control,
          pointerId: event.pointerId,
          fromLabel: event.target !== control,
          x: event.clientX,
          y: event.clientY,
          phase: "down"
        }
      : null;
  };
  const movedLayerMouse = (event: ReactPointerEvent<HTMLFieldSetElement>, gesture: LayerMouseGesture) =>
    Math.abs(event.clientX - gesture.x) > 4 || Math.abs(event.clientY - gesture.y) > 4;
  const trackLayerMouse = (event: ReactPointerEvent<HTMLFieldSetElement>) => {
    const gesture = layerMouse.current;
    if (gesture?.pointerId === event.pointerId && movedLayerMouse(event, gesture)) cancelLayerMouse();
  };
  const releaseLayerMouse = (event: ReactPointerEvent<HTMLFieldSetElement>) => {
    const gesture = layerMouse.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    if (gesture.phase === "down" && event.button === 0 && !movedLayerMouse(event, gesture) &&
        layerControlFor(event.target) === gesture.control) {
      gesture.phase = "released";
    } else cancelLayerMouse();
  };
  const captureLayerClick = (event: ReactMouseEvent<HTMLFieldSetElement>) => {
    const control = layerControlFor(event.target);
    const gesture = layerMouse.current;
    layerMouse.current = null;
    const click = event.nativeEvent;
    // Native forwarding is a separate click with the source click's timestamp.
    // Some Chromium versions forward mouse metadata; others use non-pointer
    // click metadata also used for keyboard activation. Only the immediately
    // associated control of a proven label gesture can use this one-shot proof.
    const priorLabel = labelActivation.current;
    labelActivation.current = null;
    mouseToggle.current = null;
    if (priorLabel && control === priorLabel.control && event.target === control &&
        click.isTrusted && click.button === 0 && click.timeStamp === priorLabel.origin.timeStamp &&
        priorLabel.origin.eventPhase === Event.NONE) {
      if (priorLabel.cancelled || priorLabel.origin.defaultPrevented ||
          !priorLabel.label.isConnected || priorLabel.label.control !== control ||
          !priorLabel.viewport.isConnected || !priorLabel.viewport.contains(control) ||
          control.ownerDocument.activeElement !== control || !control.ownerDocument.hasFocus()) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      mouseToggle.current = { control, click };
      return;
    }
    if (event.detail === 0 || event.button !== 0 || !control) return;
    if (gesture?.control !== control) return;
    const active = control.ownerDocument.activeElement;
    const viewport = panelRef.current?.closest(".canvas-viewport");
    const nativeFocusLeft = click.isTrusted && active !== control && active !== viewport;
    if (gesture.phase !== "released" || nativeFocusLeft) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (event.target === control) {
      // React's onChange consumes this exact native click, not a later toggle.
      mouseToggle.current = { control, click };
    } else if (viewport && click instanceof PointerEvent && click.isTrusted &&
               click.pointerType === "mouse" && click.pointerId === gesture.pointerId) {
      const label = layerLabelFor(event.target);
      if (label) labelActivation.current = { label, control, viewport, origin: click, cancelled: false };
    }
  };

  const groups = new Map<string, CanvasLayerRow[]>();
  for (const row of layers) {
    if (!sourceEdits || !row.sourceGroup || !row.sourceTarget || row.sourceReadOnly) continue;
    const id = row.sourceGroup.bindingId;
    groups.set(id, [...(groups.get(id) ?? []), row]);
  }
  const ja = typeof document !== "undefined" && document.documentElement.lang.startsWith("ja");
  const completedToggle = (event: React.ChangeEvent<HTMLInputElement>, toggle: () => void) => {
    if (event.currentTarget.disabled || event.defaultPrevented || event.nativeEvent.defaultPrevented) return;
    const control = event.currentTarget;
    const completedWithMouse = mouseToggle.current?.control === control && mouseToggle.current.click === event.nativeEvent;
    mouseToggle.current = null;
    toggle();
    if (completedWithMouse) onMouseToggleComplete?.(control);
  };
  const contextRowHandlers = (target: LayerContextTarget) => ({
    onContextMenu: (event: ReactMouseEvent<HTMLElement>) => {
      if (!hasActions(target)) return;
      event.preventDefault();
      event.stopPropagation();
      const anchor = event.currentTarget;
      setHoveredName(null);
      setContextMenu({ ...target, anchor, restoreFocus: anchor.querySelector("input") ?? anchor });
    },
    onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => {
      if (event.key !== "ContextMenu" && !(event.key === "F10" && event.shiftKey)) return;
      if (!hasActions(target)) return;
      event.preventDefault();
      event.stopPropagation();
      const anchor = event.currentTarget;
      setHoveredName(null);
      setContextMenu({ ...target, anchor, restoreFocus: event.target instanceof HTMLElement ? event.target : anchor });
    }
  });
  const previewAnchor = (target: HTMLElement) =>
    target.classList.contains("canvas-layer-name") ? target : target.querySelector<HTMLElement>(".canvas-layer-name");
  const nameHandlers = (label: string, description?: string) => {
    const track = (row: HTMLElement, set: React.Dispatch<React.SetStateAction<LayerNamePreview | null>>) => {
      const anchor = previewAnchor(row);
      if (anchor) set(current => current?.anchor === anchor && current.label === label && current.description === description
        ? current : { label, description, anchor });
    };
    const forget = (row: HTMLElement, set: React.Dispatch<React.SetStateAction<LayerNamePreview | null>>) => {
      const anchor = previewAnchor(row);
      set(current => current?.anchor === anchor ? null : current);
    };
    return {
      onFocus: (event: React.FocusEvent<HTMLElement>) => {
        setHoveredName(null);
        track(event.currentTarget, setFocusedName);
      },
      // A layout/scroll-driven pointer-enter must not replace the newly
      // keyboard-focused label with whatever moved under a stationary mouse.
      onPointerMove: (event: ReactPointerEvent<HTMLElement>) => {
        if (event.pointerType === "mouse" || event.pointerType === "pen") track(event.currentTarget, setHoveredName);
      },
      onPointerLeave: (event: ReactPointerEvent<HTMLElement>) => forget(event.currentTarget, setHoveredName),
      onBlur: (event: React.FocusEvent<HTMLElement>) => {
        if (!event.currentTarget.contains(event.relatedTarget)) forget(event.currentTarget, setFocusedName);
      }
    };
  };
  const resetSubject = currentMenu?.kind === "name" ? currentMenu.group.name : currentMenu?.layer.label;
  const resetAction = viewOnly ? (ja ? "ソース設定に戻す" : "Restore Source visibility") : currentMenu?.kind === "name"
    ? (ja ? "個別設定に戻す" : "Restore individual settings")
    : (ja ? "Moduleの既定に戻す" : "Use Module default");
  const resetLabel = resetSubject && (ja ? `${resetSubject}を${resetAction}` : `${resetAction} for ${resetSubject}`);
  const renderRow = (layer: CanvasLayerRow, detail = false) => {
    const overridden = detail && namedSettingFor(layer.name) !== undefined;
    const originalUnknown = detail && layer.sourceVisible === null;
    const visibilityUnknown = viewOnly ? typeof layer.viewVisible !== "boolean" : originalUnknown;
    const originalDescription = originalUnknown ? (ja ? "個別設定: 不明" : "Individual setting: unknown") : undefined;
    const reason = !sourceEdits ? undefined : viewOnly
      ? (!canToggleCanvasLayerView(layer) ? (ja ? "同名レイヤーの一括操作を使ってください。" : "Use the matching layer group.")
        : typeof layer.viewVisible !== "boolean" ? (ja ? "現在のSourceでは表示を確認できません。" : "Visibility unavailable in the current Source.") : undefined)
      : overridden
      ? (ja ? "名前の設定が優先されています。" : "The name setting takes precedence.")
      : layer.sourceVisible === null
      ? (ja ? "現在のSourceでは表示を確認できません。" : "Visibility unavailable in the current Source.")
      : layer.sourceReadOnly || (layer.sourceControl?.kind === "binding" && !layer.sourceGroup)
      ? (ja ? "このSourceの値はCanvasから変更できません。" : "This Source value cannot be changed from Canvas.")
      : !layer.sourceTarget
      ? (ja ? "この文書からはこのLayerを変更できません。" : "This Layer cannot be changed from this document.")
      : undefined;
    const impact = detail || (namedMode && layer.isDefault) ? layer.sourceGroup : undefined;
    const displayed = viewOnly ? layer.viewVisible : layer.effectiveSourceVisible;
    const gate = detail ? (displayed === null
      ? (ja ? "実効: 不明" : "Effective: unknown")
      : displayed ? (ja ? "実効: 表示" : "Effective: shown") : (ja ? "実効: 非表示" : "Effective: hidden")) : undefined;
    const description = [originalDescription, gate, reason].filter(Boolean).join(" · ") || undefined;
    const disabled = sourceEdits && (sourceEditsDisabled || !!reason);
    const definition = impact && onGroupDefinition && !sourceEditsDisabled ? () => onGroupDefinition(impact.bindingId) : undefined;
    return <div key={layer.id} className="canvas-layer-entry" {...contextRowHandlers({ kind: "layer", layer })}>
      <div className={impact ? "canvas-layer-impact-row" : undefined}>
        <label className="canvas-layer-row" {...nameHandlers(layer.label, description)}
          tabIndex={disabled && description ? 0 : undefined}
          aria-label={disabled && description ? layer.label : undefined}
          aria-description={disabled ? description : undefined}>
          <input type="checkbox" aria-label={detail && ja ? `${layer.label}を表示（個別）` : `Show layer ${layer.label}`}
            aria-checked={visibilityUnknown ? "mixed" : undefined}
            aria-description={description}
            ref={control => { if (control && (detail || viewOnly)) control.indeterminate = visibilityUnknown; }}
            checked={viewOnly ? layer.viewVisible === true : detail ? layer.sourceVisible === true : !hiddenLayerIds.has(layer.id)}
            disabled={disabled}
            onKeyDown={event => {
              if (event.key !== "F12" || !definition) return;
              event.preventDefault();
              event.stopPropagation();
              definition();
            }}
            onChange={event => completedToggle(event, () => onToggle(layer.id))}
          />
          <span className="canvas-layer-name" data-layer-description={description}>{layer.label}</span>
        </label>
        {impact && <LayerImpactInfo name={impact.name} ja={ja} onDefinition={definition} viewOnly={viewOnly} />}
      </div>
    </div>;
  };

  const renderNamedGroup = (group: CanvasNamedLayerGroup, index: number) => {
    const open = expandedNames.has(group.name);
    const indeterminate = group.state === "mixed" || group.state === "unavailable";
    const detailsId = `${panelId}-layer-${index}`;
    const detailsLabel = ja ? `${group.name}の個別レイヤー` : `Individual layers for ${group.name}`;
    const status = !group.editableName ? (ja ? "この名前には一括設定を使えません。" : "This name cannot be changed as a group.")
      : group.state === "mixed" ? (ja ? "混在" : "Mixed")
      : group.state === "unavailable" ? (ja ? "表示状態が不明" : "Visibility unknown")
      : group.rows.length === 0 ? (ja ? "設定のみ" : "Setting only") : undefined;
    const disabled = sourceEditsDisabled || !onNamedToggle || !group.editableName ||
      (viewOnly && !group.rows.some(row => typeof row.viewVisible === "boolean"));
    return <div key={group.name} className="canvas-layer-named-group">
      <div className="canvas-layer-named-header">
        <label className="canvas-layer-row" {...nameHandlers(group.name, status)}
          tabIndex={disabled && status ? 0 : undefined}
          aria-label={disabled && status ? group.name : undefined}
          aria-description={disabled ? status : undefined}
          {...contextRowHandlers({ kind: "name", group })}>
          <input type="checkbox" aria-label={ja ? `${group.name}のレイヤーをまとめて表示` : `Show all layers named ${group.name}`}
            aria-checked={indeterminate ? "mixed" : group.state === "on"}
            aria-description={status}
            checked={group.state === "on"} disabled={disabled}
            ref={control => { if (control) control.indeterminate = indeterminate; }}
            onChange={event => {
              completedToggle(event, () => onNamedToggle?.(group.name));
              event.currentTarget.indeterminate = indeterminate;
            }}
          />
          <span className="canvas-layer-name" data-layer-description={status}>{group.name}</span>
        </label>
        {group.rows.length > 0 && <button type="button" className="canvas-layer-disclosure"
          aria-label={detailsLabel} title={detailsLabel} aria-expanded={open} aria-controls={detailsId}
          onClick={() => {
            setContextMenu(null);
            setFocusedName(null);
            setHoveredName(null);
            setExpandedNames(previous => {
              const next = new Set(previous);
              if (next.has(group.name)) next.delete(group.name);
              else next.add(group.name);
              return next;
            });
          }}>{open ? "▾" : "▸"}</button>}
      </div>
      {group.rows.length > 0 && <div id={detailsId} className="canvas-layer-details" hidden={!open}>
        {group.rows.map(row => renderRow(row, true))}
      </div>}
    </div>;
  };

  return (
    <fieldset
      ref={panelRef}
      className={namedMode ? "canvas-layer-panel canvas-layer-panel-named" : "canvas-layer-panel"}
      aria-label="Canvas layer visibility"
      style={{ left: `${position.left}px`, top: `${position.top}px`,
        // Preserve a scrollable panel below the mode chrome even when the
        // available vertical space is smaller than the ordinary panel cap.
        maxHeight: safeTopInset > 0 ? `min(38vh, max(0px, calc(100% - ${safeTopInset + 2 * VIEWPORT_GUTTER}px)))` : undefined }}
      onPointerDownCapture={startLayerMouse}
      onPointerMoveCapture={trackLayerMouse}
      onPointerUpCapture={releaseLayerMouse}
      onClickCapture={captureLayerClick}
      onPointerLeave={cancelLayerMouse}
      onPointerDown={(event) => event.stopPropagation()}
      onPointerMove={movePanel}
      onPointerUp={endDrag}
      onPointerCancel={(event) => { cancelLayerMouse(); endDrag(event); }}
      onLostPointerCapture={(event) => { cancelLayerMouse(); endDrag(event); }}
      onWheel={(event) => { cancelLayerMouse(); event.stopPropagation(); }}
      onContextMenu={(event) => { cancelLayerMouse(); event.stopPropagation(); }}
      onKeyDown={(event) => {
        layerMouse.current = null;
        cancelLayerMouse();
        if (event.key === "Escape") {
          setHoveredName(null);
          setFocusedName(null);
        }
        event.stopPropagation();
      }}
      onBlur={(event) => {
        const gesture = layerMouse.current;
        const target: EventTarget = event.target;
        if (gesture && layerControlFor(target) === gesture.control &&
            // Mousedown on label text may briefly move the already focused
            // checkbox to this same viewport before native label forwarding.
            !(gesture.fromLabel && gesture.phase === "down" &&
              event.relatedTarget === panelRef.current?.closest(".canvas-viewport"))) cancelLayerMouse();
      }}
    >
      <legend>{namedMode ? <button type="button" className="canvas-layer-panel-disclosure"
        aria-label={ja ? "レイヤーパネル" : "Layers panel"} title={ja ? "レイヤーパネル" : "Layers panel"}
        aria-expanded={panelExpanded} aria-controls={panelId}
        onClick={() => {
          setContextMenu(null);
          setFocusedName(null);
          setHoveredName(null);
          setPanelExpanded(value => !value);
        }}><span aria-hidden="true">{panelExpanded ? "▾" : "▸"}</span><LayersGlyph /></button> : <LayersGlyph />}</legend>
      <button
        type="button"
        className="canvas-layer-move-handle command-ribbon-handle"
        aria-label="Move Layers panel"
        title="Drag to move Layers panel"
        onPointerDown={beginDrag}
        onClick={(event) => event.stopPropagation()}
      >
        <span className="command-ribbon-grip" aria-hidden="true">⋮⋮</span>
      </button>
      <div id={panelId} className="canvas-layer-list" role="group" aria-label="Layer visibility list" hidden={namedMode && !panelExpanded}>
        {namedMode ? <>{layers.filter(layer => layer.isDefault).map(layer => renderRow(layer))}
          {namedGroups.map(renderNamedGroup)}</> : layers.map(layer => {
          const group = layer.sourceGroup;
          const children = group ? groups.get(group.bindingId) : undefined;
          if (!group || !children?.length) return renderRow(layer);
          if (children[0] !== layer) return null;
          const knownImpact = group.impact === "nonLayer";
          const groupDisabled = sourceEditsDisabled || children.some(child => child.sourceVisible === null);
          const unknownImpact = ja ? "他の用途への影響は未確認" : "Other Source effects unknown";
          return <div key={group.bindingId} className="canvas-layer-binding-group">
            <div className={knownImpact ? "canvas-layer-impact-row" : undefined}>
              <label className="canvas-layer-row" {...nameHandlers(group.name, knownImpact ? undefined : unknownImpact)}
                tabIndex={!knownImpact && groupDisabled ? 0 : undefined}
                aria-label={!knownImpact && groupDisabled ? group.name : undefined}
                aria-description={!knownImpact && groupDisabled ? unknownImpact : undefined}>
                <input type="checkbox" aria-label={`Show layer group ${group.name}`}
                  aria-description={knownImpact ? undefined : unknownImpact}
                  checked={children.every(child => child.sourceVisible === true)}
                  disabled={groupDisabled}
                  onKeyDown={event => {
                    if (event.key !== "F12" || groupDisabled) return;
                    event.preventDefault();
                    event.stopPropagation();
                    onGroupDefinition?.(group.bindingId);
                  }}
                  onChange={event => completedToggle(event, () => onGroupToggle?.(children))}
                />
                <span className="canvas-layer-name" data-layer-description={knownImpact ? undefined : unknownImpact}>{group.name}</span>
              </label>
              {knownImpact && <LayerImpactInfo name={group.name} ja={ja}
                onDefinition={!groupDisabled && onGroupDefinition ? () => onGroupDefinition(group.bindingId) : undefined} />}
            </div>
            <details>
              <summary className="canvas-layer-controlled-disclosure"
                aria-label={ja ? "対象Layer" : "Controlled Layers"} title={ja ? "対象Layer" : "Controlled Layers"} />
              {children.map(child => <span key={child.id} className="canvas-layer-child canvas-layer-name" tabIndex={0}
                {...nameHandlers(child.label)} {...contextRowHandlers({ kind: "layer", layer: child })}>{child.label}</span>)}
            </details>
          </div>;
        })}
      </div>
      {namePreview && !currentMenu && createPortal(<div ref={namePreviewRef} role="tooltip" hidden
        className="canvas-layer-name-popover">
        <div>{namePreview.label}</div>
        {namePreview.description && <div className="canvas-layer-name-popover-description">{namePreview.description}</div>}
      </div>, namePreview.anchor.ownerDocument.body)}
      {currentMenu && createPortal(<>
        <div className="canvas-layer-context-shield" aria-hidden="true"
          onPointerDown={event => {
            event.preventDefault();
            event.stopPropagation();
            event.currentTarget.setPointerCapture?.(event.pointerId);
          }}
          onPointerMove={event => event.stopPropagation()}
          onPointerUp={event => event.stopPropagation()}
          onPointerCancel={event => { event.stopPropagation(); closeMenu(currentMenu, true); }}
          onWheel={event => event.stopPropagation()}
          onClick={event => {
            event.preventDefault();
            event.stopPropagation();
            closeMenu(currentMenu, true);
          }}
          onContextMenu={event => {
            event.preventDefault();
            event.stopPropagation();
            closeMenu(currentMenu, true);
          }} />
        <div ref={menuRef} className="canvas-layer-context-menu" role="menu"
        aria-label={resetSubject}
        onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setContextMenu(null); }}
        onPointerDown={event => event.stopPropagation()}
        onContextMenu={event => { event.preventDefault(); event.stopPropagation(); }}
        onKeyDown={event => {
          event.stopPropagation();
          if (event.key === "Escape" || event.key === "Tab") {
            event.preventDefault();
            closeMenu(currentMenu, true);
          } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("[role=menuitem]")];
            const index = items.indexOf(event.target as HTMLButtonElement);
            items[(index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
          }
        }}>
        {canNavigate(currentMenu) && <button ref={actionRef} type="button" role="menuitem"
          onClick={event => {
            event.stopPropagation();
            if (!currentMenu.anchor.isConnected || currentMenu.anchor.closest("[hidden]") || !canNavigate(currentMenu)) return;
            closeMenu(currentMenu, false);
            onLayerDefinition?.(currentMenu.kind === "name" ? currentMenu.group : currentMenu.layer);
          }}>{ja ? "レイヤー定義へ移動" : "Go to Layer Definition"}</button>}
        {canNavigateAssignment(currentMenu) && <button ref={canNavigate(currentMenu) ? undefined : actionRef} type="button" role="menuitem"
          onClick={event => {
            event.stopPropagation();
            if (!currentMenu.anchor.isConnected || currentMenu.anchor.closest("[hidden]") || !canNavigateAssignment(currentMenu)) return;
            closeMenu(currentMenu, false);
            onLayerAssignment?.(currentMenu.kind === "name" ? currentMenu.group : currentMenu.layer);
          }}>{ja ? "レイヤー割当へ移動" : "Go to Layer Assignment"}</button>}
        {canReset(currentMenu) && <button ref={canNavigate(currentMenu) || canNavigateAssignment(currentMenu) ? undefined : actionRef} type="button" role="menuitem" aria-label={resetLabel || undefined}
          onClick={event => {
            event.stopPropagation();
            if (!currentMenu.anchor.isConnected || currentMenu.anchor.closest("details")?.open === false ||
                !canReset(currentMenu)) return;
            closeMenu(currentMenu, true);
            if (currentMenu.kind === "name") onNamedReset?.(currentMenu.group.name);
            else onResetToModuleDefault?.(currentMenu.layer.id);
          }}>{resetAction}</button>}
        </div>
      </>, currentMenu.anchor.ownerDocument.body)}
    </fieldset>
  );
};
