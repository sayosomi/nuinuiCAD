import { parseDslNumericLiteralOptions, type DslNumericOptionSpan, type DslNumericLiteralOptions } from "./dslNumericTypeOptions";
import type { DslSpan } from "./dslTypes";

export type DslNumericLiteralMetadata = {
  span: DslSpan;
  options: DslNumericLiteralOptions;
  optionSpans: readonly DslNumericOptionSpan[];
};

type ScanResult =
  | { kind: "valid"; metadata: DslNumericLiteralMetadata }
  | { kind: "invalid"; span: DslSpan; suffixSpan: DslSpan; message: string };

/** The caller owns the numeric token (and, for Style, its unit). */
export const scanDslNumericLiteralMetadata = (source: string, open: number, end: number): ScanResult | null => {
  if (open >= end || source[open] !== "(") return null;
  let depth = 1;
  let close = open + 1;
  while (close < end) {
    if (source[close] === "(") depth++;
    else if (source[close] === ")" && --depth === 0) break;
    close++;
  }
  const span = { start: open, end: Math.min(close + 1, end) };
  if (close === end) return { kind: "invalid", span, suffixSpan: span, message: "数値リテラルの設定の「(」が閉じられていません。" };
  if (span.end === open + 2 || source.slice(open + 1, close).trim() === "") {
    return { kind: "invalid", span, suffixSpan: span, message: "数値リテラルには step、min、max のいずれかを指定してください。" };
  }
  const { options, diagnostics, optionSpans } = parseDslNumericLiteralOptions(source, span);
  if (options) return { kind: "valid", metadata: { span, options, optionSpans: optionSpans ?? [] } };
  const first = diagnostics[0];
  return { kind: "invalid", span: first?.span ?? span, suffixSpan: span, message: first?.message ?? "数値リテラルの設定が無効です。" };
};

/** The decimal fast paths use this grammar; the scalar and geometry expression lexers own theirs. */
export const authoredDecimalPrefix = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/;

export const authoredNumericLiteralParts = (source: string, prefix = authoredDecimalPrefix) => {
  const raw = prefix.exec(source)?.[0];
  if (!raw) return null;
  if (raw.length === source.length) return { raw, metadata: null };
  const suffix = scanDslNumericLiteralMetadata(source, raw.length, source.length);
  return suffix?.kind === "valid" && suffix.metadata.span.end === source.length
    ? { raw, metadata: suffix.metadata }
    : null;
};
