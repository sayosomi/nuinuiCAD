// Both Canvas hosts paint the same candidate, hover and provisional selection.
// These styles carry no authority to select an object or edit Source.
export const referencePickStroke = (draft: boolean, hover: boolean) => ({
  stroke: draft ? "var(--canvas-selection)" : "var(--canvas-pick-candidate)",
  strokeWidth: draft ? 5 : hover ? 4 : 2.5,
  opacity: draft ? 0.9 : hover ? 0.95 : 1,
  strokeDasharray: !draft && hover ? "8 4" : undefined
});

export const referencePickPoint = (draft: boolean, hover: boolean) => ({
  r: draft ? 7 : hover ? 8 : 6,
  fill: draft ? "var(--canvas-selection)" : "var(--canvas-background)",
  stroke: draft ? "var(--canvas-selection)" : "var(--canvas-pick-candidate)",
  strokeWidth: draft ? 2.5 : hover ? 3 : 1.5,
  opacity: draft || hover ? 0.95 : 0.72
});

export const referencePickFrame = {
  position: "absolute", inset: 0, boxSizing: "border-box",
  border: "4px solid var(--canvas-accent)", pointerEvents: "none", zIndex: 4
} as const;
