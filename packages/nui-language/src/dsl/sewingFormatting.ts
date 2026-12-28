import { scanCallArgs, scanDslNesting } from "./dslArgScanner";
import { parseSewingStatement } from "./dslSewingParser";

type Pair = { open: number; close: number; openLine: number; closeLine: number };
type Layout = {
  callOpen: number | null;
  edits: { from: number; to: number; text: string }[];
};

/**
 * The parser identifies sewing declarations on logical text. Only use offsets
 * from the equally sized, comment-masked physical lines when making edits.
 * A null layout leaves an incomplete statement entirely untouched.
 */
export function sewingLayout(
  logicalText: string,
  opensOnNextLine: boolean,
  source: string,
  code: string,
  pairs: readonly Pair[],
): Layout | null {
  const parsed = parseSewingStatement(logicalText, opensOnNextLine);
  const edits: Layout["edits"] = [];
  if (!parsed) return { callOpen: null, edits };
  if (!parsed.statement || parsed.diagnostics.length) return null;

  const { name, nameSpan, operation, opensBlock, exported } = parsed.statement;
  const callOpen = nameSpan ? code.indexOf("(") : null;
  const gap = (from: number, to: number, text: string) => {
    const original = source.slice(from, to);
    if (from <= to && original !== text && /^[ \t]*$/.test(original)) edits.push({ from, to, text });
  };
  const before = (offset: number, text: string) => gap(code.slice(0, offset).trimEnd().length, offset, text);
  if (exported) before(code.indexOf(operation), " ");
  if (callOpen !== null) {
    const nameEnd = code.slice(0, callOpen).trimEnd().length;
    before(nameEnd - name.length, " ");
    gap(nameEnd, callOpen, "");
  }
  if (operation === "free") before(code.indexOf("["), " ");
  if (opensBlock && code.trimEnd().endsWith("{")) before(code.lastIndexOf("{"), " ");

  for (const { open, close, openLine, closeLine } of pairs) {
    const span = { start: open + 1, end: close };
    const { args, errors } = scanCallArgs(code, span);
    if (errors.length) return null;
    if (!args.length) {
      if (code[open] === "[") return null;
      continue;
    }
    // The shared call formatter owns multiline declarations and nested named
    // calls. Keep lists, tuples and short single-argument declarations compact.
    if (open === callOpen) {
      if (args.length !== 1 || openLine !== closeLine) continue;
    } else if (code[open] === "(" && args.some(arg => arg.keySpan)) {
      continue;
    }

    const commas = scanDslNesting(code, span).topLevelCommas;
    for (const [index, { keySpan, valueSpan }] of args.entries()) {
      const start = keySpan?.start ?? valueSpan.start;
      if (keySpan) gap(keySpan.end + 1, valueSpan.start, " ");
      if (index === 0) gap(open + 1, start, "");
      else gap(commas[index - 1]! + 1, start, " ");
      gap(valueSpan.end, commas[index] ?? close, "");
    }
    if (commas.length === args.length) gap(commas.at(-1)! + 1, close, "");
  }
  return { callOpen, edits };
}
