import { describe, expect, it } from "vitest";
import {
  panViewportByScreenDelta,
  screenToWorld,
  VIEWPORT_ZOOM_STEP,
  worldToScreen,
  zoomViewportAt
} from "./viewport";

describe("viewport geometry", () => {
  const viewport = { panX: 35, panY: -18, zoom: 2.5 };
  const size = { width: 800, height: 600 };

  it("defines the shared deterministic zoom step", () => {
    expect(VIEWPORT_ZOOM_STEP).toBe(1.1);
  });

  it("converts fractional coordinates in both directions with pan and zoom", () => {
    const world = { x: 12.4, y: -27.8 };
    const screen = { x: 466, y: 351.5 };

    expect(worldToScreen(world, size, viewport)).toEqual(screen);
    expect(screenToWorld(screen, size, viewport)).toEqual({
      x: expect.closeTo(world.x),
      y: expect.closeTo(world.y)
    });
  });

  it("maps positive world Y upward on screen in both directions", () => {
    const unpanned = { panX: 0, panY: 0, zoom: 1 };
    expect(worldToScreen({ x: 0, y: 10 }, size, unpanned)).toEqual({ x: 400, y: 290 });
    expect(screenToWorld({ x: 400, y: 290 }, size, unpanned)).toEqual({ x: 0, y: 10 });
  });

  it("preserves exact panned and zoomed reference points formerly checked by Canvas", () => {
    const canvasSize = { width: 500, height: 400 };
    const canvasViewport = { panX: 20, panY: -10, zoom: 2 };
    expect(worldToScreen({ x: 10, y: -5 }, canvasSize, canvasViewport)).toEqual({ x: 290, y: 200 });
    expect(screenToWorld({ x: 290, y: 200 }, canvasSize, canvasViewport)).toEqual({ x: 10, y: -5 });
    expect(worldToScreen({ x: -12.5, y: 27.25 }, canvasSize, canvasViewport)).toEqual({ x: 245, y: 135.5 });
    expect(screenToWorld({ x: 245, y: 135.5 }, canvasSize, canvasViewport)).toEqual({ x: -12.5, y: 27.25 });
  });

  it("keeps the world point under an anchor fixed while zooming", () => {
    const anchor = { x: 100, y: 80, width: 500, height: 300 };
    const initial = { panX: 0, panY: 0, zoom: 1 };
    const worldAtAnchor = screenToWorld(anchor, anchor, initial);
    const zoomed = zoomViewportAt(initial, 2, anchor, (candidateZoom) => candidateZoom);

    expect(zoomed).toEqual({ panX: 150, panY: 70, zoom: 2 });
    expect(worldToScreen(worldAtAnchor, anchor, zoomed)).toEqual({ x: anchor.x, y: anchor.y });
  });

  it("applies screen pan deltas without changing zoom", () => {
    expect(panViewportByScreenDelta(viewport, 14, -9)).toEqual({
      panX: 49,
      panY: -27,
      zoom: 2.5
    });
  });

  it("leaves zoom policy decisions to the supplied normalizer", () => {
    const initial = { panX: 0, panY: 0, zoom: 1 };
    const normalizeCanvasZoom = (candidateZoom: number) =>
      Number.isFinite(candidateZoom) && candidateZoom > 0 ? candidateZoom : null;
    const normalizeOutputPreviewZoom = (candidateZoom: number) =>
      Math.min(20, Math.max(0.1, candidateZoom));

    expect(zoomViewportAt(initial, 100, undefined, normalizeCanvasZoom).zoom).toBe(100);
    expect(zoomViewportAt(initial, 100, undefined, normalizeOutputPreviewZoom).zoom).toBe(20);
  });
});
