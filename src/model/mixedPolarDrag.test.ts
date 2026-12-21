import { describe, expect, it } from "vitest";
import { projectMixedPolarDrag, type MixedPolarDragConstraint } from "./mixedPolarDrag";

describe("fixed-operand polar drag", () => {
  const angled: MixedPolarDragConstraint = {
    fixed: "angle", angleDeg: 90, origin: { x: 5, y: 3 }, start: { x: 5, y: 13 }, initialValue: 10
  };
  const radial: MixedPolarDragConstraint = {
    fixed: "distance", distance: 10, origin: { x: 5, y: 3 }, start: { x: 15, y: 3 }, initialValue: 0
  };

  it("projects onto the evaluated angle in the positive direction", () => {
    const projected = projectMixedPolarDrag(angled, 12, 4);
    expect(projected?.value).toBeCloseTo(14, 12);
    expect(projected?.point.x).toBeCloseTo(5, 12);
    expect(projected?.point.y).toBeCloseTo(17, 12);
    expect(projectMixedPolarDrag(angled, 0, -10)).toBeNull();
    expect(projectMixedPolarDrag(angled, 0, -11)).toBeNull();
  });

  it("keeps a bound radius without inventing an angle at its center", () => {
    const projected = projectMixedPolarDrag(radial, -4, 8);
    expect(projected?.value).toBeCloseTo(53.130102354156, 12);
    expect(projected?.point.x).toBeCloseTo(11, 12);
    expect(projected?.point.y).toBeCloseTo(11, 12);
    expect(projectMixedPolarDrag(radial, -10, 0)).toBeNull();
    expect(projectMixedPolarDrag(radial, Number.POSITIVE_INFINITY, 0)).toBeNull();
  });
});
