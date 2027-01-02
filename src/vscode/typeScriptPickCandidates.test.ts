import { expect, it } from "vitest";
import { fitCanvasViewportToBounds } from "../geometry/canvasViewportFit";
import { worldToScreen } from "../geometry/viewport";
import { fitPickViewport, pickPointLabels,referencePickOutputs } from "./typeScriptPickCandidates";

it("keeps fitted triangle endpoints below Pick controls while preserving custom pan and zoom", () => {
  const bounds = { minX: 0, minY: -8, maxX: 20, maxY: 20 };
  const size = { width: 900, height: 520 };
  const before = fitCanvasViewportToBounds({ bounds, size, currentZoom: 1 })!;
  const point = { x: 0, y: 20 };
  expect(worldToScreen(point, size, before).y).toBeLessThan(140);
  const pick = fitPickViewport(bounds, size, before, 140)!;
  expect(worldToScreen(point, size, pick).y).toBeGreaterThan(140);
  expect(worldToScreen({ x: 20, y: -8 }, size, pick).y).toBeLessThan(520);
  expect(fitPickViewport(bounds, size, { ...before, panX: before.panX + 1 }, 140)).toBeUndefined();
  expect(fitPickViewport(bounds, size, { ...before, zoom: before.zoom * 2 }, 140)).toBeUndefined();
  expect(fitPickViewport(bounds, size, before, 0)).toBeUndefined();
});

it("keeps the staged label readable among coincident path endpoints", () => {
  const screen = { x: 41, y: 27 };
  const a = { id: "a", name: "a", screen };
  const end = { id: "end", name: "straight.end", screen };
  const near = { id: "near", name: "b", screen: { x: 42, y: 27 } };
  expect(pickPointLabels([end, a, near], null)).toEqual([a, near]);
  expect(pickPointLabels([end, a, near], end.id)).toEqual([end, near]);
  expect(pickPointLabels([a, end, near], end.id)).toEqual([end, near]);
});

it("fits a moved point below Pick controls only while the previous automatic view is still active", () => {
  const size = { width: 393, height: 773 };
  const before = { minX: 0, minY: 0, maxX: 20, maxY: 20 };
  const current = fitCanvasViewportToBounds({ bounds: before, size, currentZoom: 1 })!;
  const moved = { ...before, minY: -8, maxY: 30 };
  const point = { x: 0, y: 30 };
  expect(worldToScreen(point, size, current).y).toBeLessThan(140);
  const during = fitPickViewport(moved, size, current, 140, false, current);
  expect(during).toBeDefined();
  expect(worldToScreen(point, size, during!).y).toBeGreaterThan(140);
  for (const manual of [{ ...current, panX: current.panX + 1 }, { ...current, zoom: current.zoom * 2 }]) {
    expect(fitPickViewport(moved, size, manual, 140, false, current)).toBeUndefined();
  }
});


it("does not make a computed overlay a Pick target even at a coincident coordinate", () => {
  const shown={path:["shown"],kind:"point" as const,point:{x:3,y:4}};
  const overlay={path:["computed"],kind:"point" as const,point:{x:3,y:4}};
  const output={path:["shown"],site:"entry.ts:1",instance:"entry",ordinal:0,projection:"result" as const,frames:[]};
  expect(referencePickOutputs([shown,overlay],[output],"point")).toEqual([output]);
  expect(referencePickOutputs([overlay],[output],"point")).toEqual([]);
});
