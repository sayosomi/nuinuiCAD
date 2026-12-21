export type RgbaColor = {
  red: number;
  green: number;
  blue: number;
  alpha: number;
  hasExplicitAlpha: boolean;
};

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

const cssNumber = (value: string): number | null => {
  const match = /^([+-]?(?:\d+\.?\d*|\.\d+))(%)?$/.exec(value.trim());
  if (!match) return null;
  const parsed = Number(match[1]);
  if (!Number.isFinite(parsed)) return null;
  return match[2] ? parsed / 100 : parsed;
};

const cssChannel = (value: string): number | null => {
  const parsed = cssNumber(value);
  if (parsed === null) return null;
  return clamp(value.trim().endsWith("%") ? parsed * 255 : parsed, 0, 255);
};

const cssAlpha = (value: string): number | null => {
  const parsed = cssNumber(value);
  if (parsed === null) return null;
  return clamp(value.trim().endsWith("%") ? parsed : parsed, 0, 1);
};

const parseFunctionalColor = (value: string): RgbaColor | null => {
  const match = /^(rgba?)\((.*)\)$/i.exec(value.trim());
  if (!match) return null;

  const body = match[2].trim();
  const usesCommas = body.includes(",");
  let channels: string[];
  let alphaValue: string | undefined;

  if (usesCommas) {
    const parts = body.split(",").map((part) => part.trim());
    if (parts.length !== 3 && parts.length !== 4) return null;
    channels = parts.slice(0, 3);
    alphaValue = parts[3];
  } else {
    const slashParts = body.split("/").map((part) => part.trim());
    if (slashParts.length > 2) return null;
    channels = slashParts[0]?.split(/\s+/).filter(Boolean) ?? [];
    alphaValue = slashParts[1];
  }

  if (channels.length !== 3) return null;
  const red = cssChannel(channels[0]);
  const green = cssChannel(channels[1]);
  const blue = cssChannel(channels[2]);
  const alpha = alphaValue === undefined ? 1 : cssAlpha(alphaValue);
  if (red === null || green === null || blue === null || alpha === null) return null;

  return {
    red,
    green,
    blue,
    alpha,
    hasExplicitAlpha: alphaValue !== undefined
  };
};

/** Parses the CSS color forms emitted by VS Code theme variables. */
export const parseCssColor = (value: string): RgbaColor | null => {
  const trimmed = value.trim();
  const hex = /^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.exec(trimmed);
  if (hex) {
    const digits = hex[1];
    const expanded = digits.length <= 4
      ? digits.split("").map((digit) => `${digit}${digit}`).join("")
      : digits;
    return {
      red: Number.parseInt(expanded.slice(0, 2), 16),
      green: Number.parseInt(expanded.slice(2, 4), 16),
      blue: Number.parseInt(expanded.slice(4, 6), 16),
      alpha: expanded.length === 8 ? Number.parseInt(expanded.slice(6, 8), 16) / 255 : 1,
      hasExplicitAlpha: expanded.length === 8
    };
  }
  return parseFunctionalColor(trimmed);
};

export const compositeCssColorOver = (color: RgbaColor, background: RgbaColor): RgbaColor => ({
  red: color.red * color.alpha + background.red * (1 - color.alpha),
  green: color.green * color.alpha + background.green * (1 - color.alpha),
  blue: color.blue * color.alpha + background.blue * (1 - color.alpha),
  alpha: 1,
  hasExplicitAlpha: false
});
