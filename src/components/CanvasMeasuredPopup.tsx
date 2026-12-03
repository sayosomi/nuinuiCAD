import {
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEventHandler,
  type PointerEventHandler,
  type ReactNode
} from "react";
import {
  CANVAS_POPUP_MAX_HEIGHT_PX,
  canvasPopupVisibleBounds,
  placeCanvasPopup,
  type CanvasPopupSize
} from "./canvasPopupPlacement";
import type { ViewportSize } from "./canvasViewport";

type CanvasMeasuredPopupProps = {
  pointer: { x: number; y: number };
  viewportSize: ViewportSize;
  visibleTopInset?: number;
  className: string;
  measurementKey: string;
  role?: string;
  ariaLabel?: string;
  ariaActiveDescendant?: string;
  tabIndex?: number;
  autoFocus?: boolean;
  contextMenuData?: string;
  onKeyDown?: KeyboardEventHandler<HTMLDivElement>;
  onPointerDown?: PointerEventHandler<HTMLDivElement>;
  onMeasuredSizeChange?: (size: CanvasPopupSize) => void;
  children: ReactNode;
};

export const CanvasMeasuredPopup = ({
  pointer,
  viewportSize,
  visibleTopInset,
  className,
  measurementKey,
  role,
  ariaLabel,
  ariaActiveDescendant,
  tabIndex,
  autoFocus,
  contextMenuData,
  onKeyDown,
  onPointerDown,
  onMeasuredSizeChange,
  children
}: CanvasMeasuredPopupProps) => {
  const popupRef = useRef<HTMLDivElement>(null);
  const measuredSizeRef = useRef<CanvasPopupSize | null>(null);
  const [measuredSize, setMeasuredSize] = useState<CanvasPopupSize | null>(null);
  const visibleBounds = visibleTopInset === undefined
    ? null
    : canvasPopupVisibleBounds(viewportSize, visibleTopInset);
  const maximumHeight = visibleBounds
    ? Math.min(CANVAS_POPUP_MAX_HEIGHT_PX, visibleBounds.height)
    : undefined;
  const hasUsableInsetBounds = !visibleBounds || (visibleBounds.width > 0 && (maximumHeight ?? 0) > 0);

  useLayoutEffect(() => {
    const popup = popupRef.current;
    if (!popup) return;
    const measure = () => {
      const rect = popup.getBoundingClientRect();
      const next = { width: rect.width, height: rect.height };
      const previous = measuredSizeRef.current;
      if (previous?.width === next.width && previous.height === next.height) return;
      measuredSizeRef.current = next;
      setMeasuredSize(next);
      onMeasuredSizeChange?.(next);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(popup);
    return () => observer.disconnect();
  }, [measurementKey, onMeasuredSizeChange, pointer.x, pointer.y, visibleTopInset, viewportSize.height, viewportSize.width]);

  const placement = measuredSize
    ? placeCanvasPopup(pointer, measuredSize, viewportSize, undefined, undefined, visibleTopInset)
    : { left: 0, top: 0 };
  return (
    <div
      ref={popupRef}
      className={className}
      data-canvas-popup-bounded={visibleBounds ? "true" : undefined}
      role={role}
      aria-label={ariaLabel}
      aria-activedescendant={ariaActiveDescendant}
      tabIndex={tabIndex}
      autoFocus={autoFocus}
      data-vscode-context={contextMenuData}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      style={{
        left: placement.left,
        top: placement.top,
        ...(visibleBounds ? {
          boxSizing: "border-box" as const,
          minWidth: 0,
          minHeight: 0,
          maxWidth: visibleBounds.width,
          maxHeight: maximumHeight,
          overflowX: "hidden" as const,
          overflowY: "auto" as const,
          overscrollBehavior: "contain" as const
        } : {}),
        ...(visibleBounds && !hasUsableInsetBounds
          ? { display: "none" as const }
          : measuredSize
            ? {}
            : { visibility: "hidden" as const, pointerEvents: "none" as const })
      }}
    >
      {children}
    </div>
  );
};
