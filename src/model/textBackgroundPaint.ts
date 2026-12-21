import type { DrawingModifierBackground, DrawingModifierStrokeColor } from "../types/geometry";
import { autoContrastTextBackground } from "./colorContrast";
import { compositeCssColorOver, parseCssColor } from "./cssColor";

const HEX = /^#[\da-f]{6}$/i;
export const WHITE_OUTPUT_BACKDROP = "#FFFFFF";

const asOpaqueHex = (color: { red: number; green: number; blue: number }) =>
  "#" + [color.red, color.green, color.blue].map(channel =>
    Math.round(channel).toString(16).padStart(2, "0")).join("").toUpperCase();

/** Resolve the effective label paint, without modifying authored paint or
 * sampling the draw stack. The underlying surface is the host backdrop,
 * never a previously painted shape. Formal output supplies opaque white. */
export const resolveTextBackgroundPaint = (
  background: DrawingModifierBackground | undefined,
  backdropCss: string,
  hostBackdropCss = WHITE_OUTPUT_BACKDROP
): DrawingModifierStrokeColor | undefined => {
  if (!background || background.kind === "none") return undefined;
  if (background.kind !== "autoContrast") return background;
  const white = parseCssColor(WHITE_OUTPUT_BACKDROP)!;
  const host = parseCssColor(hostBackdropCss);
  const base = host ? compositeCssColorOver(host, white) : white;
  const backdrop = parseCssColor(backdropCss);
  const effectiveBackdrop = backdrop ? compositeCssColorOver(backdrop, base) : base;
  const foreground = HEX.test(background.foreground) ? parseCssColor(background.foreground) : null;
  const hex = foreground ? autoContrastTextBackground(foreground, effectiveBackdrop) : asOpaqueHex(effectiveBackdrop);
  return hex === null ? undefined : { kind: "fixed", hex };
};
