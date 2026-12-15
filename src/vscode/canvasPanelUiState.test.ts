import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canvasLayerVisibilityKeyForName } from "../model/canvasLayerPresentation";
import { initialCadUiState, useCadUiStore } from "../state/cadUiStore";
import { bindCanvasPanelUiState } from "./canvasPanelUiState";

const seam = canvasLayerVisibilityKeyForName("seam");
const defaultLayer = canvasLayerVisibilityKeyForName("default");

const initial = {
  hiddenCanvasLayerIds: new Set<string>(),
  canvasViewport: { panX: 0, panY: 0, zoom: 1 },
  showCanvasPoints: true, showCanvasPointNames: true,
  showCanvasGeometryNames: false, showCanvasDirectionArrows: false, showCanvasFills: true,
};
const changed = {
  hiddenCanvasLayerIds: new Set([seam, defaultLayer]),
  canvasViewport: { panX: 137, panY: -53, zoom: 2 },
  showCanvasPoints: false, showCanvasPointNames: false,
  showCanvasGeometryNames: true, showCanvasDirectionArrows: true, showCanvasFills: false,
};
const changedDisplay = { canvasViewport: changed.canvasViewport, showCanvasPoints: changed.showCanvasPoints,
  showCanvasPointNames: changed.showCanvasPointNames, showCanvasGeometryNames: changed.showCanvasGeometryNames,
  showCanvasDirectionArrows: changed.showCanvasDirectionArrows, showCanvasFills: changed.showCanvasFills };
const snapshot = { version: 1, ...changedDisplay };
const legacySnapshot = { ...snapshot, hiddenCanvasLayerIds: [seam, defaultLayer] };

const nativePanel = (seed?: unknown) => {
  let state: unknown = seed;
  return {
    postMessage: vi.fn(),
    getState: vi.fn(() => state),
    setState: vi.fn((payload: unknown) => { state = JSON.parse(JSON.stringify(payload)); }),
  };
};

describe("Canvas panel UI state", () => {
  let stop: (() => void) | undefined;
  beforeEach(() => useCadUiStore.setState(initialCadUiState()));
  afterEach(() => stop?.());

  it("persists only actual display changes and restores viewport and display flags, not old Layer toggles before the next renderer mounts", () => {
    const panel = nativePanel();
    stop = bindCanvasPanelUiState(panel);
    const ui = useCadUiStore.getState();
    ui.toggleCanvasLayerVisibility(seam);
    ui.toggleCanvasLayerVisibility(defaultLayer);
    ui.setCanvasViewport(changed.canvasViewport);
    useCadUiStore.setState({
      showCanvasPoints: false, showCanvasPointNames: false,
      showCanvasGeometryNames: true, showCanvasDirectionArrows: true, showCanvasFills: false,
    });
    expect(panel.setState).toHaveBeenCalledTimes(2);
    expect(panel.setState).toHaveBeenLastCalledWith(snapshot);
    useCadUiStore.setState({ hiddenCanvasLayerIds: new Set(changed.hiddenCanvasLayerIds),
      canvasViewport: { ...changed.canvasViewport }, canvasSelectionEligibleElementIds: new Set() });
    expect(panel.setState).toHaveBeenCalledTimes(2);
    stop();
    useCadUiStore.setState(initialCadUiState());
    stop = bindCanvasPanelUiState(panel);
    expect(useCadUiStore.getState()).toMatchObject({ ...changedDisplay, hiddenCanvasLayerIds: new Set() });
    expect(panel.setState).toHaveBeenCalledTimes(2);
    useCadUiStore.getState().resetCanvasViewport();
    expect(panel.setState).toHaveBeenCalledTimes(3);
    expect(panel.getState()).toEqual({ ...snapshot, canvasViewport: initial.canvasViewport });
    expect(panel.postMessage).not.toHaveBeenCalled();
  });

  it("fills only the absent fill flag from defaults, retaining other saved display state", () => {
    const legacyDisplay: Partial<typeof snapshot> = { ...snapshot };
    delete legacyDisplay.showCanvasFills;
    const panel = nativePanel(legacyDisplay);
    stop = bindCanvasPanelUiState(panel, { ...initial, showCanvasFills: false });
    expect(useCadUiStore.getState()).toMatchObject({ ...changedDisplay, showCanvasFills: false });
    useCadUiStore.getState().setShowCanvasFills(true);
    stop();
    stop = bindCanvasPanelUiState(panel, { ...initial, showCanvasFills: false });
    expect(useCadUiStore.getState()).toMatchObject({ ...changedDisplay, showCanvasFills: true });
  });

  it("keeps native panels isolated and refuses an old renderer's late cleanup", () => {
    const panelA = nativePanel(legacySnapshot);
    const panelB = nativePanel();
    const disposeA = bindCanvasPanelUiState(panelA);
    stop = bindCanvasPanelUiState(panelB);
    expect(useCadUiStore.getState()).toMatchObject(initial);
    disposeA();
    useCadUiStore.getState().panCanvasViewport(11, 22);
    expect(panelA.setState).not.toHaveBeenCalled();
    expect(panelB.setState).toHaveBeenCalledTimes(1);
    stop = bindCanvasPanelUiState(panelA);
    expect(useCadUiStore.getState()).toMatchObject({ ...changedDisplay, hiddenCanvasLayerIds: new Set() });
    const reopenedA = nativePanel();
    stop = bindCanvasPanelUiState(reopenedA);
    expect(useCadUiStore.getState()).toMatchObject(initial);
    expect(panelB.getState()).toMatchObject({ canvasViewport: { panX: 11, panY: 22, zoom: 1 } });
    expect(reopenedA.setState).not.toHaveBeenCalled();
  });

  it.each([
    undefined, [], {}, { ...snapshot, version: 2 },
    { ...snapshot, canvasViewport: { panX: Infinity, panY: 0, zoom: 1 } },
    { ...snapshot, canvasViewport: { panX: 0, panY: 0, zoom: 0 } },
    { ...snapshot, canvasViewport: { panX: 0, panY: 0, zoom: NaN } },
    { ...snapshot, showCanvasPoints: "false" },
  ])("uses defaults for absent or invalid panel data (%j)", (value) => {
    useCadUiStore.setState(changed);
    const panel = nativePanel(value);
    stop = bindCanvasPanelUiState(panel);
    expect(useCadUiStore.getState()).toMatchObject(initial);
    expect(panel.setState).not.toHaveBeenCalled();
    useCadUiStore.getState().toggleCanvasLayerVisibility(seam);
    expect(panel.setState).not.toHaveBeenCalled();
  });

  it("keeps a valid out-of-range fit zoom rather than applying an interaction clamp", () => {
    const viewport = { panX: 1, panY: 2, zoom: 25 };
    stop = bindCanvasPanelUiState(nativePanel({ ...snapshot, canvasViewport: viewport }));
    expect(useCadUiStore.getState().canvasViewport).toEqual(viewport);
  });
});

it("#2401 restores a new Canvas renderer with draggable display off and never persists it", () => {
  const panel = nativePanel({ ...snapshot, showCanvasDraggableTargets: true });
  const release = bindCanvasPanelUiState(panel);
  try {
    expect(useCadUiStore.getState().showCanvasDraggableTargets).toBe(false);
    useCadUiStore.getState().setShowCanvasDraggableTargets(true);
    expect(panel.setState).not.toHaveBeenCalled();
    useCadUiStore.getState().panCanvasViewport(10, 0);
    expect(panel.setState).toHaveBeenCalledOnce();
    expect(panel.getState()).not.toHaveProperty("showCanvasDraggableTargets");
  } finally {
    release();
  }
});
