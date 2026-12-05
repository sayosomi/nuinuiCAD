import { parseDslNumericTypeOptions, type DslNumericTypeOptions } from "./dslNumericTypeOptions";
import type { DslSpan } from "./dslTypes";

export type DslNumericLiteralMetadata = {
  span: DslSpan;
  options: DslNumericTypeOptions;
};

type ScanResult =
  | { kind: "valid"; metadata: DslNumericLiteralMetadata }
  | { kind: "invalid"; span: DslSpan; message: string };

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
  if (close === end) return { kind: "invalid", span, message: "数値リテラルの設定の「(」が閉じられていません。" };
  if (span.end === open + 2 || source.slice(open + 1, close).trim() === "") {
    return { kind: "invalid", span, message: "数値リテラルには step、min、max のいずれかを指定してください。" };
  }
  const { options, diagnostics } = parseDslNumericTypeOptions(source, span);
  if (options) return { kind: "valid", metadata: { span, options } };
  const first = diagnostics[0];
  return { kind: "invalid", span: first?.span ?? span, message: first?.message ?? "数値リテラルの設定が無効です。" };
};
