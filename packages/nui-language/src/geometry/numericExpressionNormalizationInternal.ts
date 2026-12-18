// Package-internal primitives shared by normal numeric lowering and the
// legacy sidecar's exact positional proof; not a Language Core root export.
import { authoredNumericLiteralParts } from "../dsl/dslNumericLiteralMetadata";
import { findAuthoredNumericExpressionLiteralSpans } from "./numericExpressionLiteralSpan";

/** Strip only suffixes on complete authored geometry terms. */
export const lowerAuthoredGeometryNumericWithDeletions = (
  source: string, recordDeletion?: (start: number, end: number) => void
): string => {
  if (source.indexOf("(") < 0 || source.indexOf(":") < 0) return source;
  const decimal = authoredNumericLiteralParts(source.trim());
  if (decimal) {
    if (recordDeletion && decimal.metadata) {
      const leading = source.length - source.trimStart().length;
      recordDeletion(leading + decimal.metadata.span.start, leading + decimal.metadata.span.end);
    }
    return decimal.raw;
  }
  const spans = findAuthoredNumericExpressionLiteralSpans(source);
  if (!spans) return source;
  let result = "";
  let cursor = 0;
  for (const { metadata } of spans) {
    if (!metadata) continue;
    result += source.slice(cursor, metadata.span.start);
    recordDeletion?.(metadata.span.start, metadata.span.end);
    cursor = metadata.span.end;
  }
  return result + source.slice(cursor);
};

export const escapeNumericNormalizationRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// パターン文字列→コンパイル済みRegExpのプロセス内キャッシュ。normalizeNumericExpressionInput
// はトークン(要素名・変数名)毎に正規表現を組み立てるため、文書内で繰り返し出現する
// トークンほど再構築コストが効いてくる。globalフラグ付き正規表現は String.replace が
// 呼び出し毎に内部でlastIndexを0にリセットしてから走査するため(仕様上の挙動)、
// 同一RegExpインスタンスを複数回のreplaceに使い回しても副作用は無い(test/execの
// ような手動lastIndex管理をここでは一切行わない)。
const regexCache = new Map<string, RegExp>();
export const cachedNumericNormalizationRegExp = (pattern: string, flags = "g"): RegExp => {
  const key = `${flags}\u0000${pattern}`;
  const existing = regexCache.get(key);
  if (existing) return existing;
  const regex = new RegExp(pattern, flags);
  regexCache.set(key, regex);
  return regex;
};

export const numericMeasurementNamePattern = (token: string) =>
  cachedNumericNormalizationRegExp(`(^|[(,]\\s*)${escapeNumericNormalizationRegExp(token)}(?=\\s*[,)])`);

/** Track the existing annotation removals, then the normalizer's positional
 * measurement replacements at already-resolved occurrences. Never infer a
 * reference from output text or accept a different normalized operand. */
export const legacyNumericNormalizationProjection = (
  source: string,
  normalized: string,
  occurrences: readonly { start: number; end: number; token: string; elementId: string }[]
): ((span: { start: number; end: number }) => { start: number; end: number } | null) | null => {
  if (source !== source.trim()) return null;
  const applied: { start: number; end: number; shift: number }[] = [];
  let expression = lowerAuthoredGeometryNumericWithDeletions(source, (start, end) => {
    applied.push({ start, end, shift: start - end });
  });
  if (expression !== expression.trim() || !applied.length && !occurrences.length) return null;
  const overlapsApplied = (start: number, end: number) =>
    applied.some(edit => edit.start < end && start < edit.end);
  const shiftBefore = (start: number) =>
    applied.reduce((sum, edit) => edit.end <= start ? sum + edit.shift : sum, 0);
  const ordered = [...occurrences].sort((a, b) => a.start - b.start);
  const byToken = new Map<string, typeof ordered>();
  let previousEnd = 0;
  for (const occurrence of ordered) {
    const { start, end, token, elementId } = occurrence;
    if (start < previousEnd || start >= end || end > source.length || !elementId ||
        overlapsApplied(start, end) || source.slice(start, end) !== token) return null;
    const prior = byToken.get(token);
    if (prior && prior[0]!.elementId !== elementId) return null;
    if (prior) prior.push(occurrence);
    else byToken.set(token, [occurrence]);
    previousEnd = end;
  }

  for (const [token, expected] of [...byToken].sort(([left], [right]) => right.length - left.length)) {
    const edits: typeof applied = [];
    let cursor = 0;
    let mismatched = false;
    expression = expression.replace(numericMeasurementNamePattern(token), (match: string, prefix: string, index: number) => {
      const occurrence = expected[cursor++];
      if (!occurrence) {
        mismatched = true;
        return match;
      }
      const { start, end, elementId } = occurrence;
      const shift = shiftBefore(start);
      if (index + prefix.length !== start + shift) {
        mismatched = true;
        return match;
      }
      edits.push({ start, end, shift: elementId.length - token.length });
      return prefix + elementId;
    });
    if (mismatched || cursor !== expected.length) return null;
    for (const edit of edits) applied.push(edit);
  }
  if (expression !== normalized) return null;
  return ({ start, end }) => {
    if (start < 0 || start >= end || end > source.length ||
        overlapsApplied(start, end)) return null;
    const shift = shiftBefore(start);
    return { start: start + shift, end: end + shift };
  };
};
