/** Opaque sRGB channels on the CSS 0..255 scale. */
export type OpaqueSrgb = Readonly<{ red: number; green: number; blue: number }>;

export const relativeLuminance = (color: OpaqueSrgb): number => {
  const linearize = (channel: number) => {
    const normalized = channel / 255;
    return normalized <= 0.04045
      ? normalized / 12.92
      : ((normalized + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linearize(color.red) +
    0.7152 * linearize(color.green) +
    0.0722 * linearize(color.blue);
};

/** WCAG contrast between two opaque sRGB colors. */
export const contrastRatio = (foreground: OpaqueSrgb, background: OpaqueSrgb): number => {
  const fg = relativeLuminance(foreground);
  const bg = relativeLuminance(background);
  return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
};

const MINIMUM_TEXT_CONTRAST = 4.5;
const gray = (channel: number) => ({ red: channel, green: channel, blue: channel });
const softDark = gray(0x22);
const softLight = gray(0xfa);
const black = gray(0);
const white = gray(255);

/** Pick an opaque label backing color. Null means explicitly draw no
 * backing; invalid foreground input is handled by the caller. */
export const autoContrastTextBackground = (foreground: OpaqueSrgb, backdrop: OpaqueSrgb): string | null => {
  if (contrastRatio(foreground, backdrop) >= MINIMUM_TEXT_CONTRAST) return null;

  const darkRatio = contrastRatio(foreground, softDark);
  const lightRatio = contrastRatio(foreground, softLight);
  if (Math.max(darkRatio, lightRatio) >= MINIMUM_TEXT_CONTRAST) {
    return darkRatio >= lightRatio ? "#222222" : "#FAFAFA";
  }
  return contrastRatio(foreground, black) >= contrastRatio(foreground, white) ? "#000000" : "#FFFFFF";
};
