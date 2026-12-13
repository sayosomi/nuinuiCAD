import { describe, expect, it, vi } from "vitest";
import { VSCodeApp } from "./VSCodeApp";
import { OutputPreviewApp } from "./OutputPreviewApp";
import { prepareVscodeWebviewSurface, routeVscodeWebviewSurface } from "./webviewSurfaceRouter";
import { initialCadUiState, useCadUiStore } from "../state/cadUiStore";
import type { VscodeWebviewApi } from "./protocol";

const api: VscodeWebviewApi = { postMessage: () => undefined };

describe("VS Code Webview surface routing", () => {
  it("routes the Canvas surface to the Canvas application", () => {
    expect(routeVscodeWebviewSurface("canvas", api).type).toBe(VSCodeApp);
  });

  it("routes the Output Preview surface to its dedicated application", () => {
    expect(routeVscodeWebviewSurface("outputPreview", api).type).toBe(OutputPreviewApp);
  });

  it("#2305 installs the new Canvas display snapshot before its first render", () => {
    const panel = { ...api, getState: vi.fn(() => undefined), setState: vi.fn() };
    const prepared = prepareVscodeWebviewSurface("canvas", panel, "0011");
    try {
      expect(prepared.surface.type).toBe(VSCodeApp);
      expect(useCadUiStore.getState()).toMatchObject({
        showCanvasPoints: false, showCanvasPointNames: false,
        showCanvasGeometryNames: true, showCanvasDirectionArrows: true,
        hiddenCanvasLayerIds: new Set(), canvasViewport: { panX: 0, panY: 0, zoom: 1 }
      });
      expect(panel.setState).not.toHaveBeenCalled();
    } finally {
      prepared.disposeCanvasState?.();
      useCadUiStore.setState(initialCadUiState());
    }
  });

  it("#2305 falls back to panel defaults for a malformed stored state and skips them entirely on Output Preview", () => {
    const panel = { ...api, getState: vi.fn(() => ({ version: 2 })), setState: vi.fn() };
    const output = prepareVscodeWebviewSurface("outputPreview", panel, "0011");
    expect(output.disposeCanvasState).toBeUndefined();
    expect(panel.getState).not.toHaveBeenCalled();
    const restored = prepareVscodeWebviewSurface("canvas", panel, "1010");
    try {
      expect(useCadUiStore.getState()).toMatchObject({
        showCanvasPoints: true, showCanvasPointNames: false,
        showCanvasGeometryNames: true, showCanvasDirectionArrows: false,
        hiddenCanvasLayerIds: new Set(), canvasViewport: { panX: 0, panY: 0, zoom: 1 }
      });
      expect(panel.setState).not.toHaveBeenCalled();
    } finally {
      restored.disposeCanvasState?.();
      useCadUiStore.setState(initialCadUiState());
    }
  });

  it("restores Canvas before rendering and never reads/writes state for Output Preview", () => {
    const panel = {
      ...api,
      getState: vi.fn(() => ({
        version: 1, hiddenCanvasLayerIds: [], canvasViewport: { panX: 137, panY: -53, zoom: 2 },
        showCanvasPoints: false, showCanvasPointNames: false,
        showCanvasGeometryNames: true, showCanvasDirectionArrows: true,
      })),
      setState: vi.fn(),
    };
    const output = prepareVscodeWebviewSurface("outputPreview", panel);
    expect(output.surface.type).toBe(OutputPreviewApp);
    expect(output.disposeCanvasState).toBeUndefined();
    expect(panel.getState).not.toHaveBeenCalled();

    const canvas = prepareVscodeWebviewSurface("canvas", panel);
    try {
      expect(canvas.surface.type).toBe(VSCodeApp);
      expect(panel.getState).toHaveBeenCalledTimes(1);
      expect(useCadUiStore.getState()).toMatchObject({
        showCanvasPoints: false, canvasViewport: { panX: 137, panY: -53, zoom: 2 },
      });
      expect(panel.setState).not.toHaveBeenCalled();
    } finally {
      canvas.disposeCanvasState?.();
      useCadUiStore.setState(initialCadUiState());
    }
    expect(panel.setState).not.toHaveBeenCalled();
  });

  it("rejects retired surface identifiers", () => {
    expect(() => routeVscodeWebviewSurface("modulePreview", api)).toThrow("surface kind is missing or invalid");
    expect(() => routeVscodeWebviewSurface("modulePreviewParameters", api)).toThrow(
      "The VS Code Webview surface kind is missing or invalid."
    );
  });

  it.each([undefined, null, "", "unknown", "Canvas", { kind: "canvas" }])(
    "fails closed for malformed surface kind %p",
    (surfaceKind) => {
      expect(() => routeVscodeWebviewSurface(surfaceKind, api)).toThrow(
        "The VS Code Webview surface kind is missing or invalid."
      );
    }
  );
});
