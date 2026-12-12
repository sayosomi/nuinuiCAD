import type { CanvasDisplayDefaults } from "../state/canvasDisplayDefaults";
import { canvasLayerVisibilityKeyForName } from "../model/canvasLayerPresentation";
import { initialCadUiState, useCadUiStore, type CadUiState } from "../state/cadUiStore";
import type { VscodeWebviewApi } from "./protocol";

type CanvasDisplay = Pick<CadUiState,
  "hiddenCanvasLayerIds" | "canvasViewport" | "showCanvasPoints" |
  "showCanvasPointNames" | "showCanvasGeometryNames" | "showCanvasDirectionArrows">;

const displayFor = (state: CanvasDisplay): CanvasDisplay => ({
  hiddenCanvasLayerIds: state.hiddenCanvasLayerIds,
  canvasViewport: state.canvasViewport,
  showCanvasPoints: state.showCanvasPoints,
  showCanvasPointNames: state.showCanvasPointNames,
  showCanvasGeometryNames: state.showCanvasGeometryNames,
  showCanvasDirectionArrows: state.showCanvasDirectionArrows,
});

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isLayerKey = (key: unknown): key is string => {
  if (typeof key !== "string") return false;
  if (key === canvasLayerVisibilityKeyForName("default")) return true;
  const colon = key.indexOf(":");
  if (colon < 0) return false;
  try {
    const name: unknown = JSON.parse(key.slice(colon + 1));
    return typeof name === "string" && name.length > 0 && canvasLayerVisibilityKeyForName(name) === key;
  } catch {
    return false;
  }
};

const finiteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const restore = (value: unknown): CanvasDisplay | null => {
  if (!isObject(value) || value.version !== 1) return null;
  const { hiddenCanvasLayerIds, canvasViewport, showCanvasPoints, showCanvasPointNames,
    showCanvasGeometryNames, showCanvasDirectionArrows } = value;
  if (!Array.isArray(hiddenCanvasLayerIds) || !hiddenCanvasLayerIds.every(isLayerKey) ||
      !isObject(canvasViewport) || !finiteNumber(canvasViewport.panX) ||
      !finiteNumber(canvasViewport.panY) || !finiteNumber(canvasViewport.zoom) || canvasViewport.zoom <= 0 ||
      typeof showCanvasPoints !== "boolean" || typeof showCanvasPointNames !== "boolean" ||
      typeof showCanvasGeometryNames !== "boolean" || typeof showCanvasDirectionArrows !== "boolean") return null;
  return {
    hiddenCanvasLayerIds: new Set(hiddenCanvasLayerIds),
    canvasViewport: { panX: canvasViewport.panX, panY: canvasViewport.panY, zoom: canvasViewport.zoom },
    showCanvasPoints, showCanvasPointNames, showCanvasGeometryNames, showCanvasDirectionArrows,
  };
};

const displayIsEqual = (a: CanvasDisplay, b: CanvasDisplay): boolean =>
  a.showCanvasPoints === b.showCanvasPoints &&
  a.showCanvasPointNames === b.showCanvasPointNames &&
  a.showCanvasGeometryNames === b.showCanvasGeometryNames &&
  a.showCanvasDirectionArrows === b.showCanvasDirectionArrows &&
  a.canvasViewport.panX === b.canvasViewport.panX &&
  a.canvasViewport.panY === b.canvasViewport.panY &&
  a.canvasViewport.zoom === b.canvasViewport.zoom &&
  (a.hiddenCanvasLayerIds === b.hiddenCanvasLayerIds ||
    (a.hiddenCanvasLayerIds.size === b.hiddenCanvasLayerIds.size &&
      [...a.hiddenCanvasLayerIds].every(key => b.hiddenCanvasLayerIds.has(key))));

let disposeActiveBinding: (() => void) | undefined;

/** Bootstrap only the Canvas renderer. VS Code owns the state for its native panel lifetime. */
export const bindCanvasPanelUiState = (
  api: VscodeWebviewApi,
  initialDisplay?: CanvasDisplayDefaults
): (() => void) => {
  disposeActiveBinding?.();
  useCadUiStore.setState(restore(api.getState?.()) ?? { ...displayFor(initialCadUiState()), ...initialDisplay });

  const unsubscribe = useCadUiStore.subscribe((next, previous) => {
    if (disposeActiveBinding !== dispose || displayIsEqual(next, previous)) return;
    api.setState?.({
      version: 1,
      ...displayFor(next),
      hiddenCanvasLayerIds: [...next.hiddenCanvasLayerIds],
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
