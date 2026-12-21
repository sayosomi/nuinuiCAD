import { effectiveElements, useCadDocumentStore } from "../state/cadDocumentStore";
import { useCadUiStore } from "../state/cadUiStore";
import { currentCanvasFitDrawingBounds, visibleCanvasDrawingBounds } from "../geometry/canvasDrawingBounds";
import { CANVAS_FIT_PADDING_PX, fitCanvasViewportToBounds } from "../geometry/canvasViewportFit";
import { pickModeCanvasOperationAllowed } from "../vscode/pickModeCanvasPolicy";
import { VIEWPORT_ZOOM_STEP } from "../geometry/viewport";
import type { Command, CommandContext, CommandId } from "./commandTypes";

const canvasZoomAnchor = (context?: CommandContext) => {
  const rect = context?.getCanvasViewportRect?.();
  if (!rect) return undefined;
  return {
    x: rect.width / 2,
    y: rect.height / 2,
    width: rect.width,
    height: rect.height
  };
};

const fitDrawing = (context?: CommandContext) => {
  const rect = context?.getCanvasViewportRect?.();
  if (!rect) return;

  const documentState = useCadDocumentStore.getState();
  const uiState = useCadUiStore.getState();
  const presentation = context?.getCanvasFitDrawingPresentation?.();
  const evaluation = context?.evaluation;
  if (!evaluation) return;
  const elements = presentation ? presentation.elements : effectiveElements(documentState);
  const drawing = {
    elements,
    evaluation,
    canvasLayerPresentation: presentation?.canvasLayerPresentation,
    canvasBackground: presentation?.canvasBackground
  };
  const bounds = presentation?.canvasLayerPresentation
    ? currentCanvasFitDrawingBounds({
      ...drawing,
      showCanvasPoints: uiState.showCanvasPoints,
      showCanvasFills: uiState.showCanvasFills,
      includeMirrorPreviews: presentation.includeMirrorPreviews
    })
    : visibleCanvasDrawingBounds(drawing);
  if (!bounds) return;

  const viewport = fitCanvasViewportToBounds({
    bounds,
    size: { width: rect.width, height: rect.height },
    currentZoom: uiState.canvasViewport.zoom,
    paddingPx: CANVAS_FIT_PADDING_PX
  });
  if (viewport) uiState.setCanvasViewport(viewport);
};

export const viewModeCommandDefinitions = {
  undo: {
    id: "undo",
    label: "元に戻す",
    run: (context) => {
      if (!pickModeCanvasOperationAllowed("undo", useCadUiStore.getState().activePickModeSession)) return false;
      context?.finalizeCanvasInteraction?.();
      if (context?.canvasHistory) {
        context.canvasHistory("undo");
        return;
      }
      if (useCadDocumentStore.getState().undoCanvasSelection()) return;
      useCadDocumentStore.getState().undo();
    }
  },
  redo: {
    id: "redo",
    label: "やり直す",
    run: (context) => {
      if (!pickModeCanvasOperationAllowed("redo", useCadUiStore.getState().activePickModeSession)) return false;
      context?.finalizeCanvasInteraction?.();
      if (context?.canvasHistory) {
        context.canvasHistory("redo");
        return;
      }
      if (useCadDocumentStore.getState().redoCanvasSelection()) return;
      useCadDocumentStore.getState().redo();
    }
  },
  zoomInCanvas: {
    id: "zoomInCanvas",
    label: "キャンバスを拡大",
    run: (context) => {
      const state = useCadUiStore.getState();
      const anchor = canvasZoomAnchor(context);
      state.zoomCanvasViewportAt(VIEWPORT_ZOOM_STEP, anchor);
    }
  },
  zoomOutCanvas: {
    id: "zoomOutCanvas",
    label: "キャンバスを縮小",
    run: (context) => {
      const state = useCadUiStore.getState();
      const anchor = canvasZoomAnchor(context);
      state.zoomCanvasViewportAt(1 / VIEWPORT_ZOOM_STEP, anchor);
    }
  },
  resetCanvasView: {
    id: "resetCanvasView",
    label: "キャンバス表示をリセット",
    run: () => {
      const state = useCadUiStore.getState();
      state.resetCanvasViewport();
    }
  },
  fitDrawing: {
    id: "fitDrawing",
    label: "描画全体を表示",
    run: (context) => fitDrawing(context)
  },
  toggleCanvasPointNames: {
    id: "toggleCanvasPointNames",
    label: "Toggle Point Names",
    run: () => {
      const { showCanvasPointNames } = useCadUiStore.getState();
      useCadUiStore.getState().setShowCanvasPointNames(!showCanvasPointNames);
    }
  },
  toggleCanvasGeometryNames: {
    id: "toggleCanvasGeometryNames",
    label: "Toggle Geometry Names",
    run: () => {
      const { showCanvasGeometryNames } = useCadUiStore.getState();
      useCadUiStore.getState().setShowCanvasGeometryNames(!showCanvasGeometryNames);
    }
  },
  /** Compatibility alias retained for existing host dispatchers and saved commands. */
  toggleCanvasElementNames: {
    id: "toggleCanvasElementNames",
    label: "Toggle Canvas Element Names (Legacy)",
    run: () => {
      const { showCanvasPointNames } = useCadUiStore.getState();
      useCadUiStore.getState().setShowCanvasPointNames(!showCanvasPointNames);
    }
  },
  toggleCanvasPoints: {
    id: "toggleCanvasPoints",
    label: "キャンバス点を表示/非表示",
    run: () => {
      const { showCanvasPoints } = useCadUiStore.getState();
      useCadUiStore.getState().setShowCanvasPoints(!showCanvasPoints);
    }
  },
  toggleCanvasDirectionArrows: {
    id: "toggleCanvasDirectionArrows",
    label: "Toggle Canvas Direction Arrows",
    run: () => {
      const { showCanvasDirectionArrows } = useCadUiStore.getState();
      useCadUiStore.getState().setShowCanvasDirectionArrows(!showCanvasDirectionArrows);
    }
  },
  toggleCanvasFills: {
    id: "toggleCanvasFills",
    label: "Toggle Canvas Fills",
    flushPolicy: "editor-owned",
    run: () => {
      const { showCanvasFills, setShowCanvasFills } = useCadUiStore.getState();
      setShowCanvasFills(!showCanvasFills);
    }
  },
  toggleCanvasDraggableTargets: {
    id: "toggleCanvasDraggableTargets",
    label: "Toggle Draggable Targets",
    flushPolicy: "editor-owned",
    run: () => {
      const { showCanvasDraggableTargets, setShowCanvasDraggableTargets } = useCadUiStore.getState();
      setShowCanvasDraggableTargets(!showCanvasDraggableTargets);
    }
  },
  focusCanvas: {
    id: "focusCanvas",
    label: "キャンバスへフォーカス",
    run: (context) => context?.focusCanvas?.()
  },
  focusSourceEditor: {
    id: "focusSourceEditor",
    label: "Source Editorへフォーカス",
    run: (context) => context?.focusSourceEditor?.()
  },
} satisfies Partial<Record<CommandId, Command>>;
