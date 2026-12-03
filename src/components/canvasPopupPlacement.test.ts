import { describe, expect, it } from "vitest";
import { canvasPopupVisibleBounds, placeCanvasPopup } from "./canvasPopupPlacement";

describe("Canvas popup placement", () => {
  it("prefers the pointer's lower-right and flips before clamping", () => {
    expect(placeCanvasPopup(
      { x: 100, y: 100 },
      { width: 80, height: 60 },
      { width: 400, height: 300 }
    )).toEqual({ left: 112, top: 112 });

    expect(placeCanvasPopup(
      { x: 380, y: 280 },
      { width: 80, height: 60 },
      { width: 400, height: 300 }
    )).toEqual({ left: 288, top: 208 });
  });

  it("clamps oversized popups to the viewport margin", () => {
    expect(placeCanvasPopup(
      { x: 20, y: 20 },
      { width: 500, height: 400 },
      { width: 300, height: 240 }
    )).toEqual({ left: 8, top: 8 });
  });

  it("uses a top-inset visible rectangle and caps placement within it", () => {
    const viewport = { width: 320, height: 240 };
    const bounds = canvasPopupVisibleBounds(viewport, 56);
    expect(bounds).toEqual({ left: 8, right: 312, top: 64, bottom: 232, width: 304, height: 168 });
    expect(placeCanvasPopup(
      { x: 160, y: 120 },
      { width: 500, height: 180 },
      viewport,
      undefined,
      undefined,
      56
    )).toEqual({ left: 8, top: 64 });
  });

  it("flips and clamps inset placements at each viewport edge", () => {
    const viewport = { width: 320, height: 240 };
    const popup = { width: 64, height: 72 };
    const cases = [
      { pointer: { x: 20, y: 20 }, placement: { left: 32, top: 64 } },
      { pointer: { x: 300, y: 220 }, placement: { left: 224, top: 136 } },
      { pointer: { x: 160, y: 200 }, placement: { left: 172, top: 116 } },
      { pointer: { x: 160, y: 64 }, placement: { left: 172, top: 76 } }
    ];
    for (const { pointer, placement } of cases) {
      const result = placeCanvasPopup(pointer, popup, viewport, undefined, undefined, 56);
      expect(result).toEqual(placement);
      expect(result.left).toBeGreaterThanOrEqual(8);
      expect(result.left + popup.width).toBeLessThanOrEqual(312);
      expect(result.top).toBeGreaterThanOrEqual(64);
      expect(result.top + popup.height).toBeLessThanOrEqual(232);
    }
  });

  it("normalizes zero, fractional, invalid and unusably small inset bounds", () => {
    expect(canvasPopupVisibleBounds({ width: 320, height: 240 }, 0)).toEqual({
      left: 8, right: 312, top: 8, bottom: 232, width: 304, height: 224
    });
    expect(canvasPopupVisibleBounds({ width: 320, height: 240 }, 55.5)).toEqual({
      left: 8, right: 312, top: 63.5, bottom: 232, width: 304, height: 168.5
    });
    expect(canvasPopupVisibleBounds({ width: 320, height: 240 }, Number.NaN)).toEqual({
      left: 8, right: 312, top: 8, bottom: 232, width: 304, height: 224
    });
    const small = canvasPopupVisibleBounds({ width: 12, height: 8 }, 12);
    expect(small).toEqual({ left: 8, right: 8, top: 8, bottom: 8, width: 0, height: 0 });
    expect(placeCanvasPopup(
      { x: 0, y: 0 },
      { width: Number.NaN, height: Number.POSITIVE_INFINITY },
      { width: 12, height: 8 },
      undefined,
      undefined,
      12
    )).toEqual({ left: 8, top: 8 });
  });
});
