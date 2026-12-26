import type { ScreenPoint } from "./DrawingCanvasHitTest";

export type BezierHandleHitTarget = {
  control: ScreenPoint;
};

export type PointPickHitTarget = {
  screen: ScreenPoint;
};

export const squaredScreenDistance = (a: ScreenPoint, b: ScreenPoint) => {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
};

/** The role and identity stay on the original target. The distance is a
 * screen-space fact, and does not replace the established reverse order. */
export type CanvasRadiusHitReceipt<T> = {
  target: T;
  distanceSquaredPx: number;
  order: number;
};

const visitRadiusHits = <T>(
  screen: ScreenPoint,
  targets: readonly T[],
  targetScreen: (target: T) => ScreenPoint,
  hitRadiusPx: number,
  visit: (target: T, distanceSquaredPx: number, order: number) => boolean
): void => {
  const radiusSquared = hitRadiusPx * hitRadiusPx;
  let order = 0;
  for (let index = targets.length - 1; index >= 0; index -= 1) {
    const target = targets[index]!;
    const distanceSquaredPx = squaredScreenDistance(screen, targetScreen(target));
    if (distanceSquaredPx <= radiusSquared && !visit(target, distanceSquaredPx, order++)) return;
  }
};

const collectRadiusHits = <T, R>(
  screen: ScreenPoint, targets: readonly T[], targetScreen: (target: T) => ScreenPoint,
  hitRadiusPx: number, project: (target: T, distanceSquaredPx: number, order: number) => R
): R[] => {
  const hits: R[] = [];
  visitRadiusHits(screen, targets, targetScreen, hitRadiusPx, (target, distanceSquaredPx, order) => {
    hits.push(project(target, distanceSquaredPx, order));
    return true;
  });
  return hits;
};

const radiusReceipt = <T>(target: T, distanceSquaredPx: number, order: number): CanvasRadiusHitReceipt<T> =>
  ({ target, distanceSquaredPx, order });

export const hitTestBezierHandleReceipts = <T extends BezierHandleHitTarget>(
  screen: ScreenPoint, handles: readonly T[], hitRadiusPx: number
): CanvasRadiusHitReceipt<T>[] => collectRadiusHits(screen, handles, handle => handle.control, hitRadiusPx, radiusReceipt);

export const hitTestPointPickReceipts = <T extends PointPickHitTarget>(
  screen: ScreenPoint, candidates: readonly T[], hitRadiusPx: number
): CanvasRadiusHitReceipt<T>[] => collectRadiusHits(screen, candidates, candidate => candidate.screen, hitRadiusPx, radiusReceipt);

export const hitTestBezierHandle = <T extends BezierHandleHitTarget>(
  screen: ScreenPoint,
  handles: T[],
  hitRadiusPx: number
): T | null => {
  let hit: T | null = null;
  visitRadiusHits(screen, handles, handle => handle.control, hitRadiusPx, target => {
    hit = target;
    return false;
  });
  return hit;
};

export const hitTestBezierHandles = <T extends BezierHandleHitTarget>(
  screen: ScreenPoint,
  handles: readonly T[],
  hitRadiusPx: number
): T[] => collectRadiusHits(screen, handles, handle => handle.control, hitRadiusPx, target => target);

export const hitTestPointPickCandidates = <T extends PointPickHitTarget>(
  screen: ScreenPoint,
  candidates: T[],
  hitRadiusPx: number
): T[] => collectRadiusHits(screen, candidates, candidate => candidate.screen, hitRadiusPx, target => target);
