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

// Historical spellings remain valid but are not advertised or included in the
// choice cycle. Numeric aliases retain the standard numeric editor dispatch.
const placeMirrorNumericAliases = { "0": false, "1": true } as const;
export const isPlaceMirrorNumericAlias = (token: string): token is keyof typeof placeMirrorNumericAliases =>
  Object.hasOwn(placeMirrorNumericAliases, token);

export const normalizePlaceMirrorValue = (token: string): boolean | "both" | null => {
  if (isPlaceMirrorNumericAlias(token)) return placeMirrorNumericAliases[token];
  if (token === placeMirrorValues[2]) return "both";
  const lower = token.toLowerCase();
  if (lower === placeMirrorValues[1] || lower === "yes" || lower === "on") return true;
  if (lower === placeMirrorValues[0] || lower === "no" || lower === "off") return false;
  return null;
};

// Order is the authored Value Step order; dimensions are millimetres.
export const printPaperOptions = [
  { id: "a4", widthMm: 210, heightMm: 297 },
  { id: "a3", widthMm: 297, heightMm: 420 }
] as const;
export const printPaperValues = printPaperOptions.map(option => option.id);
export const printOrientationValues = ["portrait", "landscape"] as const;

/** Physical settings are inert, shared by both output plan owners. */
export function printPaperDimensions(paper:unknown,orientation:unknown){
  const base=printPaperOptions.find(option=>option.id===paper);
  if(!base||!printOrientationValues.some(value=>value===orientation))return undefined;
  return orientation==="landscape"?{paperWidthMm:base.heightMm,paperHeightMm:base.widthMm}:{paperWidthMm:base.widthMm,paperHeightMm:base.heightMm};
}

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
