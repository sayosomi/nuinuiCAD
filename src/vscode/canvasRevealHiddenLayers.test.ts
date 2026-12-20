import { expect, it, vi } from "vitest";
import type { CanvasLayerPresentation, CanvasLayerRow } from "../model/canvasLayerPresentation";
import { canvasRevealHiddenLayers } from "./canvasRevealHiddenLayers";

const row = (id: string, label = id): CanvasLayerRow => ({
  id, name: "Seam", label, isDefault: false, sourceVisible: false,
  sourceTarget: { kind: "declaration", statementId: id }
});
const presentation = (layers: CanvasLayerRow[]): CanvasLayerPresentation => ({
  layers,
  hiddenLayerIds: new Set(layers.map(layer => layer.id)),
  layerIdByElementId: new Map(),
  unmappedModuleDrawableIds: new Set()
});

it("finds one sufficient owner and input combination without un-hiding anything", () => {
  const layers = presentation([row("owner"), row("A", "A.Seam"), row("B", "B.Seam"), row("unrelated")]);
  const result = canvasRevealHiddenLayers(layers, ({ hiddenLayerIds }) =>
    !hiddenLayerIds.has("owner") && (!hiddenLayerIds.has("A") || !hiddenLayerIds.has("B")));
  expect(result).toHaveLength(2);
  expect(result?.[0]?.id).toBe("owner");
  expect(result?.[1]?.label).toMatch(/^[AB]\.Seam$/);
  expect([...layers.hiddenLayerIds]).toEqual(["owner", "A", "B", "unrelated"]);
});

it("keeps the generic failure when clearing the layer gates cannot reveal the target", () => {
  const layers = presentation([row("owner")]);
  const compute = vi.fn(() => false);
  expect(canvasRevealHiddenLayers(layers, compute)).toBeUndefined();
  expect(compute).toHaveBeenCalledOnce();
});

it("distinguishes named settings from unavailable read-only controls", () => {
  const a = row("A", "A.Seam");
  const b = { ...row("B", "B.Seam"), sourceReadOnly: true as const };
  const layers = presentation([a, b]);
  layers.namedGroups = [{ name: "Seam", state: "off", setting: false, editableName: true, rows: [a] }];
  expect(canvasRevealHiddenLayers(layers, candidate => candidate.hiddenLayerIds.size === 0)).toEqual([
    { id: "A", label: "A.Seam", control: { kind: "named", label: "Seam" } },
    { id: "B", label: "B.Seam" }
  ]);
});

it("finds a specific layer in a large list but avoids an unbounded diagnostic search", () => {
  const layers = presentation(Array.from({ length: 256 }, (_, i) => row(String(i))));
  const one = vi.fn((candidate: CanvasLayerPresentation) => !candidate.hiddenLayerIds.has("117"));
  expect(canvasRevealHiddenLayers(layers, one)?.map(layer => layer.id)).toEqual(["117"]);
  expect(one.mock.calls.length).toBeLessThan(32);
  const all = vi.fn((candidate: CanvasLayerPresentation) => candidate.hiddenLayerIds.size === 0);
  expect(canvasRevealHiddenLayers(layers, all)).toBeUndefined();
  expect(all.mock.calls.length).toBe(32);
});

it.each(["nonLayer", "unknown"] as const)("names a %s binding without promising that toggling it reveals geometry", impact => {
  const bound: CanvasLayerRow = {
    ...row("guide", "Group Example / Guide"),
    sourceControl: { kind: "binding", bindingId: "source-show" },
    sourceGroup: { bindingId: "source-show", name: "Show", impact },
  };
  const literal: CanvasLayerRow = { ...row("seam", "Seam"), sourceControl: { kind: "literal", value: false } };
  const layers = presentation([bound, literal]);
  expect(canvasRevealHiddenLayers(layers, candidate => candidate.hiddenLayerIds.size === 0)).toEqual([
    { id: "guide", label: "Group Example / Guide", visibilityDependsOnBinding: true },
    { id: "seam", label: "Seam", control: { kind: "individual", label: "Seam" } }
  ]);
});


it("recommends an explicit named override without editing the shadowed binding", () => {
  const bound: CanvasLayerRow = {
    ...row("guide", "Group Example / Guide"),
    sourceControl: { kind: "binding", bindingId: "source-show" },
    sourceGroup: { bindingId: "source-show", name: "Show", impact: "nonLayer" },
  };
  const layers = presentation([bound]);
  layers.namedGroups = [{ name: "Seam", state: "off", setting: false, editableName: true, rows: [bound] }];
  expect(canvasRevealHiddenLayers(layers, candidate => candidate.hiddenLayerIds.size === 0)).toEqual([
    { id: "guide", label: "Group Example / Guide", control: { kind: "named", label: "Seam" } }
  ]);
});

it("#2766 offers the proven display control without changing a bound Source value", () => {
  const bound: CanvasLayerRow = { ...row("A", "A.Seam"), effectiveSourceVisible: false,
    sourceControl: { kind: "binding", bindingId: "show" }, sourceReadOnly: true };
  const privateRow: CanvasLayerRow = {
    ...row("B", "B.Seam"), effectiveSourceVisible: true, sourceTarget: undefined, hasViewOverride: true
  };
  const layers = presentation([bound, privateRow]);
  layers.namedGroups = [{ name: "Seam", state: "off", editableName: true, rows: [bound, privateRow], setting: false }];
  layers.viewOverrides = new Map([["B", { rowId: "B", sourceVisible: true, visible: false }]]);
  expect(canvasRevealHiddenLayers(layers, candidate => candidate.hiddenLayerIds.size === 0)).toEqual([
    { id: "A", label: "A.Seam", control: { kind: "individual", label: "A.Seam" } },
    { id: "B", label: "B.Seam", control: { kind: "named", label: "Seam" } }
  ]);
  expect(canvasRevealHiddenLayers(layers, () => false)).toBeUndefined();
  expect([...layers.hiddenLayerIds]).toEqual(["A", "B"]);
});
