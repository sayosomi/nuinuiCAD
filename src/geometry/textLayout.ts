import type { LabelTextReceipt } from "./labelFontPresentation";
import type { TextAnchorPosition } from "@nuinuicad/nui-language";

export const TEXT_LAYOUT_LINE_HEIGHT_EM = 1.2;
export const TEXT_LAYOUT_ASCENT_EM = 0.8;
export const TEXT_LAYOUT_DESCENT_EM = 0.2;
export const TEXT_LAYOUT_PROTECTION_PADDING_EM = 0.25;

const MAX_CACHED_LAYOUTS = 256;
const MAX_CACHED_CODEPOINTS = 65_536;
const markPattern = /\p{Mark}/u;
const graphemeSegmenter = new Intl.Segmenter("und", { granularity: "grapheme" });

export type TextLayoutBounds = Readonly<{
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}>;

export type TextLayoutRun = Readonly<{
  text: string;
  startX: number;
  advance: number;
  codepointLength: number;
}>;

export type TextLayoutLine = Readonly<{
  baselineY: number;
  bounds: TextLayoutBounds;
  width: number;
  codepointAdvances: readonly number[];
  graphemeRuns: readonly TextLayoutRun[];
}>;

export type LogicalTextLayout = Readonly<{
  sourceText: string;
  normalizedText: string;
  fontSize: number;
  width: number;
  height: number;
  bounds: TextLayoutBounds;
  lines: readonly TextLayoutLine[];
}>;

type EmRun = Readonly<{
  text: string;
  startX: number;
  advance: number;
  codepointLength: number;
}>;

type EmLine = Readonly<{
  width: number;
  codepointAdvances: readonly number[];
  graphemeRuns: readonly EmRun[];
}>;

type EmLayout = Readonly<{
  normalizedText: string;
  codepointCount: number;
  width: number;
  height: number;
  lines: readonly EmLine[];
}>;

const emLayoutCache = new Map<string, EmLayout>();
let cachedCodepointCount = 0;

const normalizeLineEndings = (text: string) => text.replace(/\r\n?/g, "\n");
const stableMetric = (value: number) => Math.round(value * 1e12) / 1e12;

const advanceEmForCodepoint = (codepoint: string): number => {
  if (markPattern.test(codepoint)) return 0;
  return codepoint.codePointAt(0)! > 0x2e80 ? 1 : 0.62;
};

const freezeEmLayout = (normalizedText: string, receipt?: LabelTextReceipt): EmLayout => {
  const lines = normalizedText.split("\n").map((line, lineIndex): EmLine => {
    const codepointAdvances: number[] = [];
    const graphemeRuns: EmRun[] = [];
    let startX = 0;

    const clusters = receipt ? receipt.lines[lineIndex].map(cluster => ({ segment: cluster.text, advances: cluster.advancesEm }))
      : Array.from(graphemeSegmenter.segment(line), part => ({ segment: part.segment, advances: [...part.segment].map(advanceEmForCodepoint) }));
    for (const part of clusters) {
      const codepoints = [...part.segment];
      const advances = part.advances;
      const advance = stableMetric(advances.reduce((sum, value) => sum + value, 0));
      codepointAdvances.push(...advances);
      graphemeRuns.push(Object.freeze({
        text: part.segment,
        startX,
        advance,
        codepointLength: codepoints.length
      }));
      startX = stableMetric(startX + advance);
    }

    return Object.freeze({
      width: startX,
      codepointAdvances: Object.freeze(codepointAdvances),
      graphemeRuns: Object.freeze(graphemeRuns)
    });
  });
  const width = lines.reduce((maximum, line) => Math.max(maximum, line.width), 0);
  const height = TEXT_LAYOUT_ASCENT_EM + TEXT_LAYOUT_DESCENT_EM + (lines.length - 1) * TEXT_LAYOUT_LINE_HEIGHT_EM;
  return Object.freeze({
    normalizedText,
    codepointCount: [...normalizedText].length,
    width,
    height,
    lines: Object.freeze(lines)
  });
};

const cachedEmLayoutFor = (text: string): EmLayout => {
  const normalizedText = normalizeLineEndings(text);
  const cached = emLayoutCache.get(normalizedText);
  if (cached) return cached;

  const layout = freezeEmLayout(normalizedText);
  if (layout.codepointCount > MAX_CACHED_CODEPOINTS) return layout;

  while (
    emLayoutCache.size >= MAX_CACHED_LAYOUTS ||
    cachedCodepointCount + layout.codepointCount > MAX_CACHED_CODEPOINTS
  ) {
    const oldest = emLayoutCache.entries().next().value as [string, EmLayout] | undefined;
    if (!oldest) break;
    emLayoutCache.delete(oldest[0]);
    cachedCodepointCount -= oldest[1].codepointCount;
  }
  emLayoutCache.set(normalizedText, layout);
  cachedCodepointCount += layout.codepointCount;
  return layout;
};

/**
 * Resolves deterministic logical text geometry in physical units. The em-unit
 * layout is shared across sizes; only this final projection is size-specific.
 */
export const resolveLogicalTextLayout = (text: string, fontSize: number, receipt?: LabelTextReceipt): LogicalTextLayout => {
  if (!Number.isFinite(fontSize) || fontSize < 0) {
    throw new RangeError("text layout font size must be finite and non-negative");
  }

  if (receipt && (receipt.text !== text ||
      receipt.lines.map(line => line.map(cluster => cluster.text).join("")).join("\n") !== normalizeLineEndings(text) ||
      receipt.lines.some(line => line.some(c => c.advancesEm.length !== [...c.text].length ||
        c.advancesEm.some(a => ![0, 0.5, 1].includes(a)))))) {
    throw new Error("The current label layout receipt does not match the source text.");
  }
  // Native receipts are revision-specific and never stored in the legacy
  // deterministic cache shared by host-neutral reference tests.
  const emLayout = receipt ? freezeEmLayout(normalizeLineEndings(text), receipt) : cachedEmLayoutFor(text);
  const lines = emLayout.lines.map((line, index): TextLayoutLine => {
    const baselineYEm = -TEXT_LAYOUT_ASCENT_EM - index * TEXT_LAYOUT_LINE_HEIGHT_EM;
    return Object.freeze({
      baselineY: stableMetric(baselineYEm * fontSize),
      bounds: Object.freeze({
        minX: 0,
        minY: stableMetric((baselineYEm - TEXT_LAYOUT_DESCENT_EM) * fontSize),
        maxX: stableMetric(line.width * fontSize),
        maxY: stableMetric((baselineYEm + TEXT_LAYOUT_ASCENT_EM) * fontSize)
      }),
      width: stableMetric(line.width * fontSize),
      codepointAdvances: Object.freeze(line.codepointAdvances.map((advance) => advance * fontSize)),
      graphemeRuns: Object.freeze(line.graphemeRuns.map((run) => Object.freeze({
        text: run.text,
        startX: stableMetric(run.startX * fontSize),
        advance: stableMetric(run.advance * fontSize),
        codepointLength: run.codepointLength
      })))
    });
  });
  return Object.freeze({
    sourceText: text,
    normalizedText: emLayout.normalizedText,
    fontSize,
    width: stableMetric(emLayout.width * fontSize),
    height: stableMetric(emLayout.height * fontSize),
    bounds: Object.freeze({ minX: 0, minY: stableMetric(-emLayout.height * fontSize), maxX: stableMetric(emLayout.width * fontSize), maxY: 0 }),
    lines: Object.freeze(lines)
  });
};

/** Existing natural-glyph width protection, shared with the optional box. */
export const protectedTextLineWidth = (
  fontSize: number, width: number, codepointAdvances: readonly number[]
): number => Math.max(fontSize, width, codepointAdvances.filter(advance => advance > 0).length * fontSize);

/** One conservative paint rectangle in the label's authored top-left, Y-up coordinates. */
export const textBackgroundBounds = (layout: LogicalTextLayout, nativeFixedCell = false): TextLayoutBounds | undefined => {
  if (layout.fontSize <= 0) return undefined;
  let width = 0;
  for (const line of layout.lines) {
    if (line.codepointAdvances.length === 0) continue;
    width = Math.max(width, nativeFixedCell ? line.width : protectedTextLineWidth(layout.fontSize, line.width, line.codepointAdvances));
  }
  if (width === 0) return undefined;
  const pad = TEXT_LAYOUT_PROTECTION_PADDING_EM * layout.fontSize;
  return { minX: -pad, minY: -layout.height - pad, maxX: width + pad, maxY: pad };
};

/** Test-only visibility into bounded cache retention without exposing its data. */
export const textLayoutCacheSizeForTests = () => ({
  strings: emLayoutCache.size,
  codepoints: cachedCodepointCount
});

export const clearTextLayoutCacheForTests = () => {
  emLayoutCache.clear();
  cachedCodepointCount = 0;
};

type TextLayoutPoint = Readonly<{ x: number; y: number }>;

/** Rotate a local label offset about its authored anchor in a Y-up plane. */
export const rotateTextLayoutOffset = ({ x, y }: TextLayoutPoint, angleDeg: number): TextLayoutPoint => {
  const angle = angleDeg % 360;
  const negate = (value: number) => value === 0 ? 0 : -value;
  switch (angle) {
    case 0: return { x, y };
    case 90:
    case -270: return { x: negate(y), y: x };
    case 180:
    case -180: return { x: negate(x), y: negate(y) };
    case 270:
    case -90: return { x: y, y: negate(x) };
    default: {
      const radians = angle * Math.PI / 180;
      const cosine = Math.cos(radians);
      const sine = Math.sin(radians);
      return { x: x * cosine - y * sine, y: x * sine + y * cosine };
    }
  }
};

type TextBlockSize = Pick<LogicalTextLayout, "width" | "height">;

/** The authored anchor expressed in the existing top-left Y-up text geometry. */
export const textAnchorInBlock = (
  { width, height }: TextBlockSize,
  position: TextAnchorPosition = "topLeft"
): TextLayoutPoint => {
  switch (position) {
    case "topLeft": return { x: 0, y: 0 };
    case "bottomLeft": return { x: 0, y: -height };
    case "topRight": return { x: width, y: 0 };
    case "bottomRight": return { x: width, y: -height };
    case "topCenter": return { x: width / 2, y: 0 };
    case "bottomCenter": return { x: width / 2, y: -height };
  }
};

/** Map an existing text-geometry point to a rotated offset from the chosen anchor. */
export const positionTextLayoutOffset = (
  { x, y }: TextLayoutPoint,
  anchorInBlock: TextLayoutPoint,
  angleDeg: number
): TextLayoutPoint => rotateTextLayoutOffset({
  x: x - anchorInBlock.x,
  y: y - anchorInBlock.y
}, angleDeg);

export const rotatedTextBlockOffsets = (
  layout: TextBlockSize,
  angleDeg: number,
  position?: TextAnchorPosition
): readonly [TextLayoutPoint, TextLayoutPoint, TextLayoutPoint, TextLayoutPoint] => {
  const { width, height } = layout;
  const anchorInBlock = textAnchorInBlock(layout, position);
  return [
    positionTextLayoutOffset({ x: 0, y: 0 }, anchorInBlock, angleDeg),
    positionTextLayoutOffset({ x: width, y: 0 }, anchorInBlock, angleDeg),
    positionTextLayoutOffset({ x: width, y: -height }, anchorInBlock, angleDeg),
    positionTextLayoutOffset({ x: 0, y: -height }, anchorInBlock, angleDeg)
  ];
};
