import { polarPointGeometryKernel } from "../geometry/geometryValueKernels";
import { degreesToRadians, normalizeDegrees, radiansToDegrees } from "../geometry/evaluateGeometryPrimitives";

type Point = { x: number; y: number };

export type MixedPolarDragConstraint = {
  origin: Point;
  start: Point;
  initialValue: number;
} & ({ fixed: "angle"; angleDeg: number } | { fixed: "distance"; distance: number });

export const sameMixedPolarDragConstraint = (
  first: MixedPolarDragConstraint | null | undefined,
  second: MixedPolarDragConstraint
): boolean => !!first && first.fixed === second.fixed && first.initialValue === second.initialValue &&
  first.origin.x === second.origin.x && first.origin.y === second.origin.y &&
  first.start.x === second.start.x && first.start.y === second.start.y &&
  (first.fixed === "angle" && second.fixed === "angle" ? first.angleDeg === second.angleDeg :
    first.fixed === "distance" && second.fixed === "distance" && first.distance === second.distance);

/** Shared by the immediate SVG projection and the Source release. */
export const projectMixedPolarDrag = (constraint: MixedPolarDragConstraint, dx: number, dy: number) => {
  if (dx === 0 && dy === 0) return null;
  const { origin, start } = constraint;
  const x = start.x + dx - origin.x;
  const y = start.y + dy - origin.y;
  if (!Number.isFinite(x) || !Number.isFinite(y) || (x === 0 && y === 0)) return null;
  let value: number;
  let point: Point;
  if (constraint.fixed === "angle") {
    const angle = degreesToRadians(constraint.angleDeg);
    value = x * Math.cos(angle) + y * Math.sin(angle);
    if (value <= 0) return null;
    point = polarPointGeometryKernel(origin, constraint.angleDeg, value);
  } else {
    value = normalizeDegrees(radiansToDegrees(Math.atan2(y, x)));
    point = polarPointGeometryKernel(origin, value, constraint.distance);
  }
  return Number.isFinite(value) && value !== constraint.initialValue &&
    Number.isFinite(point.x) && Number.isFinite(point.y) &&
    (point.x !== start.x || point.y !== start.y) ? { value, point } : null;
};
