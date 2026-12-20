import { DEFAULT_CANVAS_DISPLAY, type CanvasDisplayDefaults } from "../state/canvasDisplayDefaults";
import { initialCadUiState, useCadUiStore, type CadUiState } from "../state/cadUiStore";
import type { VscodeWebviewApi } from "./protocol";

type CanvasDisplay = Pick<CadUiState,
  "canvasViewport" | "showCanvasPoints" |
  "showCanvasPointNames" | "showCanvasGeometryNames" | "showCanvasDirectionArrows" | "showCanvasFills">;

const displayFor = (state: CanvasDisplay): CanvasDisplay => ({
  canvasViewport: state.canvasViewport,
  showCanvasPoints: state.showCanvasPoints,
  showCanvasPointNames: state.showCanvasPointNames,
  showCanvasGeometryNames: state.showCanvasGeometryNames,
  showCanvasDirectionArrows: state.showCanvasDirectionArrows,
  showCanvasFills: state.showCanvasFills,
});

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const finiteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const restore = (value: unknown, initialFills: boolean): CanvasDisplay | null => {
  if (!isObject(value) || value.version !== 1) return null;
  const { canvasViewport, showCanvasPoints, showCanvasPointNames,
    showCanvasGeometryNames, showCanvasDirectionArrows, showCanvasFills } = value;
  if (!isObject(canvasViewport) || !finiteNumber(canvasViewport.panX) ||
      !finiteNumber(canvasViewport.panY) || !finiteNumber(canvasViewport.zoom) || canvasViewport.zoom <= 0 ||
      typeof showCanvasPoints !== "boolean" || typeof showCanvasPointNames !== "boolean" ||
      typeof showCanvasGeometryNames !== "boolean" || typeof showCanvasDirectionArrows !== "boolean" ||
      (showCanvasFills !== undefined && typeof showCanvasFills !== "boolean")) return null;
  return {
    canvasViewport: { panX: canvasViewport.panX, panY: canvasViewport.panY, zoom: canvasViewport.zoom },
    showCanvasPoints, showCanvasPointNames, showCanvasGeometryNames, showCanvasDirectionArrows,
    showCanvasFills: showCanvasFills ?? initialFills,
  };
};

const displayIsEqual = (a: CanvasDisplay, b: CanvasDisplay): boolean =>
  a.showCanvasPoints === b.showCanvasPoints &&
  a.showCanvasPointNames === b.showCanvasPointNames &&
  a.showCanvasGeometryNames === b.showCanvasGeometryNames &&
  a.showCanvasDirectionArrows === b.showCanvasDirectionArrows &&
  a.showCanvasFills === b.showCanvasFills &&
  a.canvasViewport.panX === b.canvasViewport.panX &&
  a.canvasViewport.panY === b.canvasViewport.panY &&
  a.canvasViewport.zoom === b.canvasViewport.zoom;

let disposeActiveBinding: (() => void) | undefined;

/** Bootstrap only the Canvas renderer. VS Code owns the state for its native panel lifetime. */
export const bindCanvasPanelUiState = (
  api: VscodeWebviewApi,
  initialDisplay?: CanvasDisplayDefaults
): (() => void) => {
  disposeActiveBinding?.();
  useCadUiStore.setState({
    hiddenCanvasLayerIds: new Set(),
    canvasLayerViewOverrides: new Map(),
    showCanvasDraggableTargets: false,
    ...(restore(api.getState?.(), initialDisplay?.showCanvasFills ?? DEFAULT_CANVAS_DISPLAY.showCanvasFills) ?? { ...displayFor(initialCadUiState()), ...initialDisplay })
  });

  const unsubscribe = useCadUiStore.subscribe((next, previous) => {
    if (disposeActiveBinding !== dispose || displayIsEqual(next, previous)) return;
    api.setState?.({
      version: 1,
      ...displayFor(next),
    });
  });
  const dispose = () => {
    if (disposeActiveBinding !== dispose) return;
    disposeActiveBinding = undefined;
    unsubscribe();
  };
  disposeActiveBinding = dispose;
  return dispose;
};
