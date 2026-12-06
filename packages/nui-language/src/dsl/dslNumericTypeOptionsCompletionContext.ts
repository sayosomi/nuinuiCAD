import { scanDslNesting } from "./dslArgScanner";
import { scanScalarLiteral } from "../scalars/literalScanner";

const numericLiteralOptionKeys = ["step", "min", "max"] as const;

export type DslNumericTypeOptionCompletionContext = {
  from: number;
  to: number;
  options: readonly (typeof numericLiteralOptionKeys)[number][];
};

const identifier = /^[A-Za-z_][A-Za-z0-9_]*$/;
const optionWithValue = /^\s*(step|min|max)\s*:/;

const usedKeysBefore = (source: string, start: number, end: number) => new Set(
  source.slice(start, end).split(",")
    .map((part) => optionWithValue.exec(part)?.[1])
    .filter((key): key is (typeof numericLiteralOptionKeys)[number] => key === "step" || key === "min" || key === "max")
);

/** Finds only an authored numeric suffix, including an incomplete key. */
export const numericLiteralOptionCompletionContextAt = (
  logicalText: string,
  pos: number
): DslNumericTypeOptionCompletionContext | null => {
  const nesting = scanDslNesting(logicalText);
  const containers = [
    ...nesting.matchedDelimiters.map(pair => ({ open: pair.open, close: pair.close.index })),
    ...nesting.unmatchedOpeners.map(open => ({ open, close: logicalText.length }))
  ].filter(candidate => pos > candidate.open.index && pos <= candidate.close);
  const innermost = containers.sort((a, b) => b.open.index - a.open.index)[0];
  if (!innermost || innermost.open.delimiter !== "(") return null;
  const open = innermost.open.index, close = innermost.close;
  const before = logicalText.slice(0, open);
  const candidate = /(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?(?:px)?$/.exec(before);
  if (!candidate) return null;
  const tokenStart = candidate.index;
  if (tokenStart > 0 && /[\p{L}\p{N}_.@]/u.test(before[tokenStart - 1]!)) return null;
  const isWidth = candidate[0].endsWith("px");
  if (isWidth && !/^\s*width\s*:/.test(before)) return null;
  const numberEnd = isWidth ? open - 2 : open;
  const literal = scanScalarLiteral(logicalText, { start: tokenStart, end: numberEnd });
  if (literal.kind !== "number" || literal.span.end !== numberEnd) return null;

  const lastComma = logicalText.lastIndexOf(",", pos - 1);
  const fieldStart = lastComma < open ? open + 1 : lastComma + 1;
  const fieldEnd = logicalText.indexOf(",", fieldStart);
  const boundedFieldEnd = fieldEnd < 0 || fieldEnd > close ? close : fieldEnd;
  const field = logicalText.slice(fieldStart, boundedFieldEnd);
  if (field.includes(":")) return null;

  const leadingWhitespace = field.match(/^\s*/)?.[0].length ?? 0;
  const keyStart = fieldStart + leadingWhitespace;
  const key = logicalText.slice(keyStart, boundedFieldEnd).trimEnd();
  if (key && !identifier.test(key)) return null;
  if (pos < keyStart || pos > boundedFieldEnd) return null;

  const used = usedKeysBefore(logicalText, open + 1, close);
  const options = numericLiteralOptionKeys.filter((candidate) => !used.has(candidate));
  if (options.length === 0) return null;
  return { from: key ? keyStart : pos, to: key ? keyStart + key.length : pos, options };
};
