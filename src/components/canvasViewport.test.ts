import { describe, expect, it } from "vitest";
import {
  constrainedWorldDelta,
  pointDragDeltaForScreenDisplacement,
  screenToWorld,
  visibleGridStep,
  visibleWorldBounds,
  worldToScreen
} from "./canvasViewport";
import { screenToWorld as sharedScreenToWorld, worldToScreen as sharedWorldToScreen } from "../geometry/viewport";

describe("canvasViewport", () => {
  const viewport = { panX: 20, panY: -10, zoom: 2 };
  const size = { width: 500, height: 400 };

  it("re-exports the shared coordinate conversion functions unchanged", () => {
    expect(worldToScreen).toBe(sharedWorldToScreen);
    expect(screenToWorld).toBe(sharedScreenToWorld);
  });

  it("returns visible world bounds", () => {
    expect(visibleWorldBounds(size, viewport)).toEqual({
      minX: -135,
      maxX: 115,
      minY: -105,
      maxY: 95
    });
  });

  it("expands visible grid step until it reaches the minimum screen spacing", () => {
    const options = {
      gridStep: 10,
      majorGridMultiplier: 5,
      minGridSpacingPx: 8
    };

    expect(visibleGridStep(2, options)).toBe(10);
    expect(visibleGridStep(0.5, options)).toBe(50);
    expect(visibleGridStep(0.02, options)).toBe(1250);
  });

  it("uses configurable base spacing while retaining zoom-dependent coarsening", () => {
    expect(visibleGridStep(1, {
      gridStep: 2.5,
      majorGridMultiplier: 4,
      minGridSpacingPx: 8
    })).toBe(10);
  });

  it("continues to progress when major cadence is one", () => {
    expect(visibleGridStep(0.5, {
      gridStep: 10,
      majorGridMultiplier: 1,
      minGridSpacingPx: 8
    })).toBe(20);
  });

  it("returns the free 2D world delta without Shift", () => {
    expect(
      constrainedWorldDelta({
        screenDx: 20,
        screenDy: -10,
        zoom: 2,
        shiftKey: false
      })
    ).toEqual({ dx: 10, dy: 5 });
  });

  it("constrains Shift-held drag deltas to the dominant axis", () => {
    expect(
      constrainedWorldDelta({
        screenDx: 20,
        screenDy: -10,
        zoom: 2,
        shiftKey: true
      })
    ).toEqual({ dx: 10, dy: 0 });
    expect(
      constrainedWorldDelta({
        screenDx: 10,
        screenDy: -20,
        zoom: 2,
        shiftKey: true
      })
    ).toEqual({ dx: 0, dy: 10 });
    expect(
      constrainedWorldDelta({
        screenDx: 20,
        screenDy: -20,
        zoom: 2,
        shiftKey: true
      })
    ).toEqual({ dx: 10, dy: 0 });
  });
});

it("snaps the displaced world point, preserving Y-up, axis lock and unsnapped motion", () => {
  const input = { originWorldPoint: { x: 3, y: -2 }, screenDx: 9, screenDy: 6,
    zoom: 2, shiftKey: false, snapEnabled: true, spacingMm: 10 };
  expect(pointDragDeltaForScreenDisplacement(input)).toEqual({ dx: 7, dy: -8 });
  expect(pointDragDeltaForScreenDisplacement({ ...input, shiftKey: true })).toEqual({ dx: 7, dy: 0 });
  expect(pointDragDeltaForScreenDisplacement({ ...input, snapEnabled: false })).toEqual({ dx: 4.5, dy: -3 });
});
