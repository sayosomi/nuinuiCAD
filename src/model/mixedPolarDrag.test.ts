import { describe, expect, it } from "vitest";
import { mixedPolarDragLocus, projectFreePolarDrag, projectMixedPolarDrag, type MixedPolarDragConstraint } from "./mixedPolarDrag";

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
  it("keeps a free negative distance on its original half-ray",()=>{
    const negative: MixedPolarDragConstraint={...angled, start:{x:5,y:-7},initialValue:-10};
    expect(projectMixedPolarDrag(negative,12,-4)?.value).toBeCloseTo(-14,12);
    expect(projectMixedPolarDrag(negative,12,-4)?.point).toMatchObject({y:-11});
    expect(projectMixedPolarDrag(negative,0,10)).toBeNull();
    expect(projectMixedPolarDrag(negative,0,11)).toBeNull();
    expect(projectMixedPolarDrag(negative,0,3)?.value).toBeCloseTo(-7,12);
  });
  it("starts zero free distance on the forward evaluated ray, not a new angle",()=>{
    const zero: MixedPolarDragConstraint={...angled,start:angled.origin,initialValue:0};
    expect(projectMixedPolarDrag(zero,4,8)?.value).toBeCloseTo(8,12);
    expect(projectMixedPolarDrag(zero,0,-8)).toBeNull();
  });
  it("does not turn a perpendicular cursor into a signed rounding residue",()=>{
    const zero:MixedPolarDragConstraint={...angled,start:angled.origin,initialValue:0};
    expect(projectMixedPolarDrag(zero,10,0)).toBeNull();
    const negative:MixedPolarDragConstraint={...angled,start:{x:5,y:-7},initialValue:-10};
    expect(projectMixedPolarDrag(negative,-10,10)).toBeNull();
    // This is an actual tiny projection, not a transverse rounding error.
    const tiny:MixedPolarDragConstraint={fixed:"angle",angleDeg:90,origin:{x:0,y:0},start:{x:0,y:0},initialValue:0};
    expect(projectMixedPolarDrag(tiny,0,1e-14)?.value).toBeCloseTo(1e-14,18);
  });
  it("uses the opposite authored angle for the negative fixed radius",()=>{
    const negative: MixedPolarDragConstraint={...radial,fixed:"distance",distance:-10,start:{x:-5,y:3}};
    const projected=projectMixedPolarDrag(negative,10,10);
    expect(projected?.value).toBeCloseTo(270,12);
    expect(projected?.point.x).toBeCloseTo(5,12);
    expect(projected?.point.y).toBeCloseTo(13,12);
    expect(projectMixedPolarDrag(negative,10,0)).toBeNull();
  });
  it("does not edit the angle of a fixed zero-radius point",()=>{
    const zero:MixedPolarDragConstraint={...radial,fixed:"distance",distance:0,start:radial.origin};
    expect(projectMixedPolarDrag(zero,10,20)).toBeNull();
  });
});

it("shows the same oblique signed ray or circle used by projection", () => {
  const ray: MixedPolarDragConstraint = { fixed: "angle", angleDeg: 30, initialValue: -35,
    origin: { x: 3, y: 4 }, start: { x: 3 - 35 * Math.cos(Math.PI / 6), y: 4 - 35 * Math.sin(Math.PI / 6) } };
  const trajectory = mixedPolarDragLocus(ray);
  expect(trajectory.kind).toBe("ray");
  if (trajectory.kind !== "ray") return;
  const projected = projectMixedPolarDrag(ray, -10, -12);
  expect(projected?.value).toBeLessThan(-35);
  expect(projected?.point.x).toBeCloseTo(ray.origin.x + trajectory.direction.x * Math.abs(projected!.value), 10);
  expect(projected?.point.y).toBeCloseTo(ray.origin.y + trajectory.direction.y * Math.abs(projected!.value), 10);
  const circle: MixedPolarDragConstraint = { fixed: "distance", distance: -35, initialValue: 30,
    origin: ray.origin, start: ray.start };
  const circular = mixedPolarDragLocus(circle);
  expect(circular).toEqual({ kind: "circle", origin: ray.origin, radius: 35 });
  const moved = projectMixedPolarDrag(circle, -10, 12);
  expect(Math.hypot(moved!.point.x - circle.origin.x, moved!.point.y - circle.origin.y)).toBeCloseTo(35,10);
});

describe("free polar projection", () => {
  const origin = { x: 5, y: 3 };
  it("moves in world coordinates and normalizes the visual angle", () => {
    expect(projectFreePolarDrag(origin, {x:15,y:3}, -10,-10)).toEqual({distance:10,angleDeg:270});
    expect(projectFreePolarDrag(origin, {x:-5,y:3}, 0,10)).toEqual({distance:Math.sqrt(200),angleDeg:135});
  });
  it("retains the last direction at zero distance and leaves unchanged geometry untouched", () => {
    expect(projectFreePolarDrag(origin, {x:5,y:13}, 0,-10)).toEqual({distance:0,angleDeg:90});
    expect(projectFreePolarDrag(origin, {x:5,y:13}, 0,0)).toBeNull();
    expect(projectFreePolarDrag(origin, origin, 0,0)).toBeNull();
  });
});
