import type { DslSpan } from "./dslTypes";

/** Options belonging to one numeric literal (not its declared type). */
export type DslNumericLiteralOptions = {
  step?: number;
  min?: number;
  max?: number;
};

export type DslNumericLiteralOptionDiagnostic = {
  message: string;
  span: DslSpan;
  code: "invalid-number-literal-options";
};

export type DslNumericLiteralOptionsParseResult = {
  options: DslNumericLiteralOptions | null;
  diagnostics: DslNumericLiteralOptionDiagnostic[];
  optionSpans?: readonly DslNumericOptionSpan[];
};

export type DslNumericOptionSpan = { key: keyof DslNumericLiteralOptions; keySpan: DslSpan; valueSpan: DslSpan };

const numericLiteral = /^[+-]?(?:(?:\d+(?:\.\d*)?)|(?:\.\d+))(?:e[+-]?\d+)?$/i;

const trimSpan = (source: string, start: number, end: number): DslSpan => {
  while (start < end && /\s/.test(source[start])) start += 1;
  while (end > start && /\s/.test(source[end - 1])) end -= 1;
  return { start, end };
};

const matchingClose = (source: string, open: number, to: number) => {
  let depth = 0;
  for (let index = open; index < to; index += 1) {
    if (source[index] === "(") depth += 1;
    if (source[index] === ")" && --depth === 0) return index;
  }
  return -1;
};

const splitCommas = (source: string, span: DslSpan) => {
  const parts: DslSpan[] = [];
  let start = span.start;
  for (let index = span.start; index < span.end; index += 1) {
    if (source[index] !== ",") continue;
    parts.push(trimSpan(source, start, index));
    start = index + 1;
  }
  parts.push(trimSpan(source, start, span.end));
  return parts;
};

const diagnostic = (message: string, span: DslSpan): DslNumericLiteralOptionDiagnostic => ({
  message,
  span,
  code: "invalid-number-literal-options"
});

/** Validates only the option suffix whose opening delimiter belongs to a numeric literal. */
export const parseDslNumericLiteralOptions = (
  source: string,
  suffixSpan: DslSpan
): DslNumericLiteralOptionsParseResult => {
  const diagnostics: DslNumericLiteralOptionDiagnostic[] = [];
  const open = source[suffixSpan.start] === "(" ? suffixSpan.start : -1;
  const close = open < 0 ? -1 : matchingClose(source, open, suffixSpan.end);
  if (open < 0 || close < 0) {
    return { options: null, diagnostics: [diagnostic("数値リテラルの「(」が閉じられていません。", suffixSpan)] };
  }
  if (close !== suffixSpan.end - 1) {
    return {
      options: null,
      diagnostics: [diagnostic("数値リテラルの設定の後に余分なトークンがあります。", trimSpan(source, close + 1, suffixSpan.end))]
    };
  }

  const inner = trimSpan(source, open + 1, close);
  if (inner.start === inner.end) {
    return { options: null, diagnostics: [diagnostic("数値リテラルには step、min、max のいずれかを指定してください。", { start: open, end: close + 1 })] };
  }

  const options: DslNumericLiteralOptions = {};
  const seen = new Set<string>();
  const optionSpans: DslNumericOptionSpan[] = [];
  for (const part of splitCommas(source, inner)) {
    const colon = source.indexOf(":", part.start);
    const keySpan = trimSpan(source, part.start, colon < 0 ? part.end : colon);
    const valueSpan = trimSpan(source, colon < 0 ? part.end : colon + 1, part.end);
    const key = source.slice(keySpan.start, keySpan.end);
    if (colon < 0 || colon >= part.end || keySpan.start === keySpan.end || valueSpan.start === valueSpan.end) {
      diagnostics.push(diagnostic("数値リテラルの設定は key: 数値 で指定してください。", part));
      continue;
    }
    if (key !== "step" && key !== "min" && key !== "max") {
      diagnostics.push(diagnostic(`数値リテラルの設定として ${key} は使用できません。`, keySpan));
      continue;
    }
    if (seen.has(key)) {
      diagnostics.push(diagnostic(`数値リテラルの設定 ${key} が重複しています。`, keySpan));
      continue;
    }
    seen.add(key);
    const valueText = source.slice(valueSpan.start, valueSpan.end);
    const value = numericLiteral.test(valueText) ? Number(valueText) : Number.NaN;
    if (!Number.isFinite(value)) {
      diagnostics.push(diagnostic(`${key} には有限の数値を指定してください。`, valueSpan));
      continue;
    }
    if (key === "step" && value <= 0) {
      diagnostics.push(diagnostic("step には 0 より大きい数値を指定してください。", valueSpan));
      continue;
    }
    options[key] = value;
    optionSpans.push({ key, keySpan, valueSpan });
  }

  if (options.min !== undefined && options.max !== undefined && options.min > options.max) {
    diagnostics.push(diagnostic("min は max 以下にしてください。", suffixSpan));
  }
  return diagnostics.length === 0 ? { options, diagnostics, optionSpans } : { options: null, diagnostics };
};
