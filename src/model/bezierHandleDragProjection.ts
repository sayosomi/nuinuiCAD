import { degreesToRadians, normalizeDegrees, radiansToDegrees } from "../geometry/evaluateGeometryPrimitives";

type Point = { x: number; y: number };
export type BezierHandleMotionTarget = {
  anchor: Point;
  control: Point;
  storedAngleDeg: number;
  signedLength: number;
  storedAngleOffsetDeg: number;
};

/** The old Canvas's baseline-relative handle motion, shared with TS. */
export function projectBezierHandleMotion(target:BezierHandleMotionTarget,dx:number,dy:number,angleLocked=false,distanceLocked=false):
  {angle?:number;length?:number}|null {
  if(angleLocked&&distanceLocked)return null;
  const currentVector = {
    x: target.control.x - target.anchor.x,
    y: target.control.y - target.anchor.y
  };
  const currentLength = Math.hypot(currentVector.x, currentVector.y);
  const currentControlAngleDeg =
    currentLength === 0
      ? target.storedAngleOffsetDeg
      : normalizeDegrees(radiansToDegrees(Math.atan2(currentVector.y, currentVector.x)));
  const currentStoredAngleDeg = normalizeDegrees(
    currentControlAngleDeg - target.storedAngleOffsetDeg
  );

  const movedControl = {
    x: target.control.x + dx,
    y: target.control.y + dy
  };
  const movedVector = {
    x: movedControl.x - target.anchor.x,
    y: movedControl.y - target.anchor.y
  };

  if (angleLocked) {
    const angleRad = degreesToRadians(
      target.storedAngleDeg + target.storedAngleOffsetDeg
    );
    const unit = { x: Math.cos(angleRad), y: Math.sin(angleRad) };
    const projectedLength = target.signedLength + dx * unit.x + dy * unit.y;
    if (projectedLength === target.signedLength) return null;
    return { length: projectedLength };
  }

  const movedLength = Math.hypot(movedVector.x, movedVector.y);
  if (distanceLocked) {
    if (movedLength === 0) return null;
    const controlAngleDeg = normalizeDegrees(radiansToDegrees(Math.atan2(movedVector.y, movedVector.x)));
    const storedAngleDeg = normalizeDegrees(controlAngleDeg - target.storedAngleOffsetDeg);
    if (storedAngleDeg === currentStoredAngleDeg) return null;
    return { angle: storedAngleDeg };
  }

  const controlAngleDeg =
    movedLength === 0
      ? currentControlAngleDeg
      : normalizeDegrees(radiansToDegrees(Math.atan2(movedVector.y, movedVector.x)));
  const storedAngleDeg = normalizeDegrees(controlAngleDeg - target.storedAngleOffsetDeg);
  if (movedLength === currentLength && storedAngleDeg === currentStoredAngleDeg) return null;
  return { angle: storedAngleDeg, length: movedLength };
}
