/** Numeric/source attribute keys shared by the layout/output compiler and
 * typed numeric binding compiler. The file name remains stable for the
 * editor's existing import boundary; the legacy printLayout vocabulary does
 * not. */
export const layoutScaleAttrKey = "scale";

export const placeAtAttrKey = "at";
export const placeOriginAttrKey = "origin";
export const placeScaleAttrKey = "scale";
export const placeAngleAttrKey = "angle";
export const placeMirrorAttrKey = "mirror";
export const placeMirrorValues = ["false", "true", "both"] as const;

// Order is the authored Value Step order; dimensions are millimetres.
export const printPaperOptions = [
  { id: "a4", widthMm: 210, heightMm: 297 },
  { id: "a3", widthMm: 297, heightMm: 420 }
] as const;
export const printPaperValues = printPaperOptions.map(option => option.id);
export const printOrientationValues = ["portrait", "landscape"] as const;

export const outputChoiceOptions = (kind: "place" | "print", key: string | null): readonly string[] | null =>
  kind === "place" ? (key === placeMirrorAttrKey ? placeMirrorValues : null)
    : key === "paper" ? printPaperValues : key === "orientation" ? printOrientationValues : null;

export const printOverlapAttrKey = "overlap";
export const svgMarginAttrKey = "margin";

export const placeNumericAttrKeys: readonly string[] = [placeScaleAttrKey, placeAngleAttrKey];
export const placeCoordinateAttrKeys: readonly string[] = [placeAtAttrKey];
export const layoutNumericAttrKeys: readonly string[] = [layoutScaleAttrKey];
export const printNumericAttrKeys: readonly string[] = [printOverlapAttrKey];
export const svgNumericAttrKeys: readonly string[] = [svgMarginAttrKey];
