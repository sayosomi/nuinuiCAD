export const CANDIDATE_WHEEL_THRESHOLD_PX = 24;

export const canvasCandidateWheelPixels = (delta: number, mode: number, viewportHeight: number) =>
  delta * (mode === 1 ? 16 : mode === 2 ? Math.max(viewportHeight, 1) : 1);

export type CandidateWheelDelta = {
  remainder: number;
  cycles: number;
};

export const candidateWheelDeltaFor = ({
  remainder,
  deltaY,
  deltaMode,
  viewportHeight
}: {
  remainder: number;
  deltaY: number;
  deltaMode: number;
  viewportHeight: number;
}): CandidateWheelDelta => {
  const normalizedDelta = canvasCandidateWheelPixels(deltaY, deltaMode, viewportHeight);
  let nextRemainder = remainder;
  if (
    nextRemainder !== 0 &&
    normalizedDelta !== 0 &&
    Math.sign(nextRemainder) !== Math.sign(normalizedDelta)
  ) {
    nextRemainder = 0;
  }
  nextRemainder += normalizedDelta;
  if (Math.abs(nextRemainder) < CANDIDATE_WHEEL_THRESHOLD_PX) {
    return { remainder: nextRemainder, cycles: 0 };
  }

  const direction = nextRemainder > 0 ? 1 : -1;
  return {
    remainder: 0,
    cycles: direction
  };
};

export const canvasCandidatePopupForWheel = (event: WheelEvent): HTMLElement | null =>
  event.target instanceof Element
    ? event.target.closest<HTMLElement>(".canvas-overlap-candidate-menu")
    : null;

export const canvasCandidatePopupScrollport = (popup: HTMLElement, event: WheelEvent): HTMLElement | null => {
  const eventTarget = event.target instanceof HTMLElement ? event.target : popup;
  for (let current: HTMLElement | null = eventTarget; current; current = current.parentElement) {
    if (
      (current.classList.contains("canvas-overlap-candidate-menu") ||
        current.classList.contains("canvas-overlap-candidate-menu__contents")) &&
      current.scrollHeight > current.clientHeight
    ) return current;
    if (current === popup) break;
  }
  return null;
};

export const canvasCandidatePopupCanScroll = (popup: HTMLElement, event: WheelEvent): boolean =>
  canvasCandidatePopupScrollport(popup, event) !== null;
