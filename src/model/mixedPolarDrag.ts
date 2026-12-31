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

const freeDistanceSign = (constraint: MixedPolarDragConstraint & { fixed: "angle" }) =>
  constraint.initialValue < 0 ? -1 : 1;

/** The visible locus is the very same signed ray/circle as the projection. */
export const mixedPolarDragLocus = (constraint: MixedPolarDragConstraint) =>
  constraint.fixed === "angle"
    ? { kind: "ray" as const, origin: constraint.origin,
        direction: polarPointGeometryKernel({ x: 0, y: 0 }, constraint.angleDeg, freeDistanceSign(constraint)) }
    : { kind: "circle" as const, origin: constraint.origin, radius: Math.abs(constraint.distance) };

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
    // A mathematically perpendicular cursor has no signed projection. The
    // dot product can leave a rounding residual (cos(90°) is not exactly 0).
    // Only reject the uncertainty of the arithmetic, scaled to this vector;
    // no fixed physical-distance dead zone is imposed.
    if (Math.abs(value) <= Math.hypot(x,y) * Number.EPSILON * 4) return null;
    // A signed ray has two possible half-lines. Preserve the original
    // distance sign, with zero-start using the forward evaluated direction.
    // A crossing or coincident projection is not a valid committed edit.
    if (value * freeDistanceSign(constraint) <= 0) return null;
    point = polarPointGeometryKernel(origin, constraint.angleDeg, value);
  } else {
    if (constraint.distance === 0) return null;
    // A negative fixed radius reverses the authored ray but not the visual
    // target direction. Keep the signed distance, rotating only the angle.
    value = normalizeDegrees(radiansToDegrees(Math.atan2(y, x)) + (constraint.distance < 0 ? 180 : 0));
    point = polarPointGeometryKernel(origin, value, constraint.distance);
  }
  return Number.isFinite(value) && value !== constraint.initialValue &&
    Number.isFinite(point.x) && Number.isFinite(point.y) &&
    (point.x !== start.x || point.y !== start.y) ? { value, point } : null;
};

/** Free polar motion uses the legacy normalized direction and nonnegative
 * distance. An unchanged pointer preserves the authored input values. */
export const projectFreePolarDrag = (origin: Point, start: Point, dx: number, dy: number) => {
  const currentVector = { x: start.x - origin.x, y: start.y - origin.y };
  const currentDistance = Math.hypot(currentVector.x, currentVector.y);
  const currentAngleDeg = currentDistance === 0 ? 0 :
    normalizeDegrees(radiansToDegrees(Math.atan2(currentVector.y, currentVector.x)));
  const vector = { x: start.x + dx - origin.x, y: start.y + dy - origin.y };
  const distance = Math.hypot(vector.x, vector.y);
  const angleDeg = distance === 0 ? currentAngleDeg :
    normalizeDegrees(radiansToDegrees(Math.atan2(vector.y, vector.x)));
  return distance === currentDistance && angleDeg === currentAngleDeg ? null : { distance, angleDeg };
};
