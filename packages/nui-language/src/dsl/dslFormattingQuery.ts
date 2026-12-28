import { scanLabelTextTemplate, templateLineBreaksWithinHoles } from "../scalars/textTemplateScan";
import { scanCallArgs, scanDslNesting, type DslNestingDelimiter } from "./dslArgScanner";
import {
  createLogicalStatementSourceMap,
  type LogicalStatement,
  type SourceSnapshot
} from "./logicalStatementSourceMap";
import { isUnsafeDslContinuationFragment } from "./dslStatementKeywords";
import { parseSewingStatement } from "./dslSewingParser";
import { scanDslSource, type DslCommentSegment, type DslLexedLine } from "./dslTokens";
import { sewingLayout } from "./sewingFormatting";

export type DslFormattingOptions = {
  tabSize: number;
  insertSpaces: boolean;
};

export type DslFormattingSourceRange = { from: number; to: number };

export type DslFormattingTextEdit = {
  range: DslFormattingSourceRange;
  newText: string;
};

export type DslFormattingQueryInput = {
  normalizedSource: string;
  options: DslFormattingOptions;
  selectionRange?: DslFormattingSourceRange;
};

type SourceLine = DslLexedLine & { start: number; end: number };
type SewingParse = ReturnType<typeof parseSewingStatement>;
type LocalTextEdit = { from: number; to: number; text: string };
type DelimiterPair = {
  open: number;
  close: number;
  delimiter: DslNestingDelimiter;
  openLine: number;
  closeLine: number;
};
type ActiveDelimiter = {
  delimiter: DslNestingDelimiter;
  multiline: boolean;
  indent: number;
};
type SourceComment = DslCommentSegment & { from: number; to: number };

const lineStartsFor = (source: string): number[] => {
  const starts = [0];
  for (let index = 0; index < source.length; index += 1) {
    if (source[index] === "\n") starts.push(index + 1);
  }
  return starts;
};

const sourceLinesFor = (source: string): SourceLine[] => {
  const starts = lineStartsFor(source);
  return scanDslSource(source).lines.map((line, index) => ({
    ...line,
    start: starts[index]!,
    end: starts[index]! + line.text.length
  }));
};

const lineIndexAt = (starts: readonly number[], offset: number): number => {
  let low = 0;
  let high = starts.length - 1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    if (starts[middle]! <= offset) low = middle + 1;
    else high = middle - 1;
  }
  return Math.max(0, high);
};

const indentationAtLineStart = (line: string): number => /^[ \t]*/.exec(line)![0].length;

const matchingCloser = (delimiter: DslNestingDelimiter): ")" | "]" =>
  delimiter === "(" ? ")" : "]";

const delimiterPairsFor = (code: string, starts: readonly number[]): DelimiterPair[] => {
  const nesting = scanDslNesting(code);
  return nesting.matchedDelimiters.map(({ open, close }) => ({
    open: open.index,
    close: close.index,
    delimiter: open.delimiter,
    openLine: lineIndexAt(starts, open.index),
    closeLine: lineIndexAt(starts, close.index)
  }));
};

const commentsInRange = (
  lines: readonly DslLexedLine[],
  starts: readonly number[],
  from: number,
  to: number
): SourceComment[] => lines.flatMap((line, lineIndex) => line.comments.flatMap((comment) => {
  const commentFrom = starts[lineIndex]! + comment.start;
  const commentTo = starts[lineIndex]! + comment.end;
  return commentFrom < to && commentTo > from
    ? [{ ...comment, from: commentFrom, to: commentTo }]
    : [];
}));

// A sewing declaration can wrap around an outline that already contains
// blank lines. Preserve the list itself and only wrap the outer arguments.
const containsBlankLine = (
  lines: readonly DslLexedLine[], pair: DelimiterPair, preserved: readonly DelimiterPair[]
) => lines.some((line, index) =>
  index > pair.openLine && index < pair.closeLine && line.text.trim() === "" &&
  !preserved.some(inner => inner.open > pair.open && inner.close < pair.close &&
    inner.openLine < index && inner.closeLine > index)
);

const precedingIdentifierEnd = (code: string, open: number): number | null => {
  let cursor = open - 1;
  while (cursor >= 0 && /\s/.test(code[cursor]!)) cursor -= 1;
  if (cursor < 0 || !/[\p{ID_Continue}_]/u.test(code[cursor]!)) return null;
  let start = cursor;
  while (start > 0 && /[\p{ID_Continue}_]/u.test(code[start - 1]!)) start -= 1;
  // A numeric literal (including a Style unit) does not begin a call.
  if (!/[\p{ID_Start}_]/u.test(code[start]!)) return null;
  if (start > 0 && code[start - 1] === "@") {
    const callPrefix = code.slice(0, open);
    return /\b(?:move|mirrorMove)\s+@[A-Za-z_][A-Za-z0-9_:]*\s*$/.test(callPrefix)
      ? cursor + 1
      : null;
  }
  return cursor + 1;
};

const applyLocalEdits = (source: string, edits: readonly LocalTextEdit[]): string => {
  let result = source;
  for (const edit of [...edits].sort((left, right) => right.from - left.from || right.to - left.to)) {
    result = `${result.slice(0, edit.from)}${edit.text}${result.slice(edit.to)}`;
  }
  return result;
};

const canonicalCallEdits = (
  source: string,
  options: DslFormattingOptions,
  baseIndent: number,
  sewing: SewingParse
): LocalTextEdit[] | null => {
  const lines = scanDslSource(source).lines;
  const starts = lineStartsFor(source);
  const code = lines.map((line) => line.code).join("\n");
  const pairs = delimiterPairsFor(code, starts);
  const indentUnit = options.insertSpaces ? " ".repeat(Math.max(1, Math.floor(options.tabSize) || 2)) : "\t";
  const layout = sewingLayout(sewing, source, code, pairs);
  if (!layout) return null;
  const { edits, callOpen } = layout;

  for (const pair of pairs) {
    if (pair.delimiter !== "(" || (pair.open !== callOpen && precedingIdentifierEnd(code, pair.open) === null)) continue;
    if (containsBlankLine(lines, pair, pair.open === callOpen ? pairs : [])) continue;

    const scanned = scanCallArgs(code, { start: pair.open + 1, end: pair.close }, { allowOptionalKeys: true });
    if (scanned.errors.length > 0 || scanned.args.length === 0 || scanned.args.some((arg) => arg.keySpan === null)) continue;
    if (scanned.args.length === 1 && pair.closeLine === pair.openLine) continue;
    if (scanned.args.length === 1 && /^(?:export\s+)?record\b/.test(code.slice(0, pair.open).trimStart())) continue;

    const commas = scanDslNesting(code, { start: pair.open + 1, end: pair.close }).topLevelCommas;
    if (commas.length !== scanned.args.length - 1 && commas.length !== scanned.args.length) continue;

    let parentMultilineDepth = 0;
    for (const parent of pairs) {
      if (parent.open >= pair.open || parent.close <= pair.close) continue;
      if (parent.closeLine > parent.openLine) parentMultilineDepth += 1;
    }
    const argumentIndent = baseIndent + parentMultilineDepth + 1;
    const closeIndent = baseIndent + parentMultilineDepth;
    const argumentPrefix = `${indentUnit.repeat(argumentIndent)}`;
    const closingPrefix = `${indentUnit.repeat(closeIndent)}`;
    const first = scanned.args[0]!;
    const firstStart = first.keySpan!.start;
    const openingComments = commentsInRange(lines, starts, pair.open + 1, firstStart);
    if (openingComments.length === 0) {
      if (code.slice(pair.open + 1, firstStart).trim() !== "") continue;
      edits.push({ from: pair.open + 1, to: firstStart, text: `\n${argumentPrefix}` });
    } else {
      const firstComment = openingComments[0]!;
      if (code.slice(pair.open + 1, firstComment.from).trim() !== "") continue;
      edits.push({ from: pair.open + 1, to: firstComment.from, text: `\n${argumentPrefix}` });
    }

    for (let index = 0; index < scanned.args.length - 1; index += 1) {
      const comma = commas[index]!;
      const valueEnd = scanned.args[index]!.valueSpan.end;
      const nextStart = scanned.args[index + 1]!.keySpan!.start;
      if (commentsInRange(lines, starts, valueEnd, comma).length === 0 && code.slice(valueEnd, comma).trim() === "") {
        edits.push({ from: valueEnd, to: comma, text: "" });
      }
      const gapComments = commentsInRange(lines, starts, comma + 1, nextStart);
      if (gapComments.length === 0) {
        if (code.slice(comma + 1, nextStart).trim() !== "") continue;
        edits.push({ from: comma + 1, to: nextStart, text: `\n${argumentPrefix}` });
      } else {
        const firstGapComment = gapComments[0]!;
        // A comment-only line after a blank line can terminate a logical
        // statement. Preserve comments that already end the argument line.
        if (pair.open === callOpen && lineIndexAt(starts, comma) === lineIndexAt(starts, firstGapComment.from) &&
          lineIndexAt(starts, comma) < lineIndexAt(starts, nextStart)) continue;
        if (code.slice(comma + 1, firstGapComment.from).trim() !== "") continue;
        edits.push({ from: comma + 1, to: firstGapComment.from, text: `\n${argumentPrefix}` });
      }
    }

    const last = scanned.args.at(-1)!;
    const lastValueEnd = last.valueSpan.end;
    if (commas.length === scanned.args.length) {
      const trailingComma = commas.at(-1)!;
      if (trailingComma < lastValueEnd || code.slice(trailingComma + 1, pair.close).trim() !== "") continue;
      if (commentsInRange(lines, starts, lastValueEnd, trailingComma).length === 0 && code.slice(lastValueEnd, trailingComma).trim() === "") {
        edits.push({ from: lastValueEnd, to: trailingComma, text: "" });
      }
      const tailComments = commentsInRange(lines, starts, trailingComma + 1, pair.close);
      if (tailComments.length === 0) {
        edits.push({ from: trailingComma + 1, to: pair.close, text: `\n${closingPrefix}` });
      } else if (lineIndexAt(starts, tailComments.at(-1)!.to - 1) === pair.closeLine) {
        edits.push({ from: pair.close, to: pair.close, text: `\n${closingPrefix}` });
      }
    } else {
      if (code.slice(lastValueEnd, pair.close).trim() !== "") continue;
      const tailComments = commentsInRange(lines, starts, lastValueEnd, pair.close);
      if (tailComments.length === 0) {
        edits.push({ from: lastValueEnd, to: pair.close, text: `,\n${closingPrefix}` });
      } else {
        const firstLineComment = tailComments.find((comment) => comment.kind === "line");
        const lastBlockBeforeLineComment = firstLineComment
          ? tailComments.filter((comment) => comment.kind === "block" && comment.to <= firstLineComment.from).at(-1)
          : undefined;
        const commaPosition = firstLineComment
          ? lastBlockBeforeLineComment?.to ?? lastValueEnd
          : tailComments.at(-1)!.to;
        const closingNeedsNewLine = lineIndexAt(starts, tailComments.at(-1)!.to - 1) === pair.closeLine;
        const sameLineComment = firstLineComment !== undefined &&
          lineIndexAt(starts, commaPosition) === lineIndexAt(starts, firstLineComment.from);
        if (firstLineComment && sameLineComment && source.slice(commaPosition, firstLineComment.from).trim() === "") {
          edits.push({ from: commaPosition, to: firstLineComment.from, text: ", " });
          if (closingNeedsNewLine) edits.push({ from: pair.close, to: pair.close, text: `\n${closingPrefix}` });
        } else if (commaPosition === pair.close && closingNeedsNewLine) {
          edits.push({ from: pair.close, to: pair.close, text: `,\n${closingPrefix}` });
        } else {
          edits.push({ from: commaPosition, to: commaPosition, text: "," });
          if (closingNeedsNewLine) edits.push({ from: pair.close, to: pair.close, text: `\n${closingPrefix}` });
        }
      }
    }

    for (const arg of scanned.args) {
      const colon = arg.optionalSpan?.end ?? arg.keySpan!.end;
      if (arg.valueSpan.start < colon + 1) continue;
      if (lineIndexAt(starts, colon) !== lineIndexAt(starts, arg.valueSpan.start)) continue;
      if (
        commentsInRange(lines, starts, colon + 1, arg.valueSpan.start).length === 0 &&
        code.slice(colon + 1, arg.valueSpan.start).trim() === ""
      ) {
        edits.push({ from: colon + 1, to: arg.valueSpan.start, text: " " });
      }
    }
  }

  const orderedEdits = [...edits].sort((left, right) => left.from - right.from || left.to - right.to);
  for (let index = 1; index < orderedEdits.length; index += 1) {
    const previous = orderedEdits[index - 1]!;
    const current = orderedEdits[index]!;
    if (previous.to > current.from || (previous.from === current.from && previous.to === current.to)) return [];
  }
  return orderedEdits;
};

const isSafeStatement = (
  statement: LogicalStatement,
  statementText: string,
  invalidContinuationLines: ReadonlySet<number>
): boolean => {
  if (statement.structural) return true;
  if (statement.physicalNewlineInString || statement.unterminatedTemplateHole) return false;
  if (Array.from({ length: statement.range.endLine - statement.range.startLine + 1 }, (_, index) =>
    invalidContinuationLines.has(statement.range.startLine + index)
  ).some(Boolean)) return false;

  const logicalNesting = scanDslNesting(statement.logicalText);
  if (logicalNesting.unmatchedOpeners.length > 0 || logicalNesting.unmatchedClosers.length > 0) return false;
  // The raw formatter must not turn an incomplete label operand into an
  // apparently finished list of arguments. Preserve it until the user repairs it.
  let validHoleBreaks=!statement.templateHoleLineBreaks?.length;
  if (/^text\b/.test(statement.logicalText)) {
    const call = logicalNesting.matchedDelimiters.find(pair => /^.*\blabel\s*$/.test(statement.logicalText.slice(0, pair.open.index)));
    if (call) {
      const text = scanCallArgs(statement.logicalText, { start: call.open.index + 1, end: call.close.index })
        .args.find(arg => arg.key === "text");
      const template=text?scanLabelTextTemplate(statement.logicalText,text.valueSpan):null;
      if(template?.kind==="error")return false;
      if(text&&statement.templateHoleLineBreaks?.length)validHoleBreaks=templateLineBreaksWithinHoles(template,statement.templateHoleLineBreaks.map(row=>row.logicalOffset));
    }
  }

  if(!validHoleBreaks)return false;
  const lines = scanDslSource(statementText).lines;
  if (lines.some(line => line.unterminatedQuote)) return false;
  const code = lines.map((line) => line.code).join("\n");
  const nesting = scanDslNesting(code);
  if (nesting.unmatchedOpeners.length > 0 || nesting.unmatchedClosers.length > 0) return false;
  for (const pair of nesting.matchedDelimiters) {
    if (pair.open.delimiter !== "(") continue;
    const args = scanCallArgs(code, { start: pair.open.index + 1, end: pair.close.index }, { allowOptionalKeys: true });
    if (args.errors.length > 0) return false;
  }
  return true;
};

/** The nesting scanner is authoritative for braces across physical lines,
 * including a closing interpolation brace in a continued quoted template. */
const braceCountsForLines = (lines:readonly DslLexedLine[])=>{
  const code=lines.map(line=>line.code).join("\n"),starts=lineStartsFor(code);
  const counts=lines.map(()=>({opens:0,closes:0}));
  for(const position of scanDslNesting(code).unquotedBracePositions){
    const line=counts[lineIndexAt(starts,position)]!;
    if(code[position]==="{")line.opens+=1;else line.closes+=1;
  }
  return counts;
};

const blockDepthBeforeLines = (lines: readonly DslLexedLine[]): number[] => {
  const depths: number[] = [];
  let depth = 0;
  for (const {opens,closes} of braceCountsForLines(lines)) {
    depths.push(depth);
    depth = Math.max(0, depth + opens - closes);
  }
  return depths;
};

const formatStatementIndentation = (
  source: string,
  initialBlockDepth: number,
  options: DslFormattingOptions,
  continuationLines: ReadonlySet<number>
): string => {
  const lines = scanDslSource(source).lines;
  const starts = lineStartsFor(source);
  const code = lines.map((line) => line.code).join("\n");
  const pairs = delimiterPairsFor(code, starts);
  const unquotedBraces=new Set(scanDslNesting(code).unquotedBracePositions);
  const pairAtOpen = new Map(pairs.map((pair) => [pair.open, pair]));
  const pairAtClose = new Map(pairs.map((pair) => [pair.close, pair]));
  const indentUnit = options.insertSpaces ? " ".repeat(Math.max(1, Math.floor(options.tabSize) || 2)) : "\t";
  const delimiterStack: ActiveDelimiter[] = [];
  const braceIndents = Array.from({ length: initialBlockDepth }, (_, index) => index);
  const output: string[] = [];
  let globalOffset = 0;

  for (const [lineIndex, line] of lines.entries()) {
    const lineCode = line.code;
    const firstCodeIndex = lineCode.search(/\S/);
    const lookaheadDelimiters = [...delimiterStack];
    const lookaheadBraces = [...braceIndents];
    let indent = lookaheadDelimiters.at(-1)?.multiline
      ? lookaheadDelimiters.at(-1)!.indent + 1
      : lookaheadBraces.length;
    let cursor = firstCodeIndex;
    let consumedCloser = false;
    while (cursor >= 0 && cursor < lineCode.length) {
      const character = lineCode[cursor]!;
      if ((character === ")" || character === "]") && pairAtClose.has(globalOffset+cursor)) {
        const active = lookaheadDelimiters.at(-1);
        if (!active || matchingCloser(active.delimiter) !== character) break;
        lookaheadDelimiters.pop();
        if (active.multiline) indent = active.indent;
        consumedCloser = true;
        cursor += 1;
        while (cursor < lineCode.length && /\s/.test(lineCode[cursor]!)) cursor += 1;
        continue;
      }
      if (character === "}" && unquotedBraces.has(globalOffset+cursor)) {
        const blockIndent = lookaheadBraces.pop();
        indent = blockIndent ?? Math.max(0, lookaheadBraces.length);
        consumedCloser = true;
        cursor += 1;
        while (cursor < lineCode.length && /\s/.test(lineCode[cursor]!)) cursor += 1;
        continue;
      }
      break;
    }
    if (!consumedCloser && delimiterStack.at(-1)?.multiline) indent = delimiterStack.at(-1)!.indent + 1;
    else if (!consumedCloser && continuationLines.has(lineIndex)) indent = lookaheadBraces.length + 1;

    const leadingLength = indentationAtLineStart(line.text);
    const shouldPreserveBlockCommentText = line.startsInBlockComment;
    const replacement = shouldPreserveBlockCommentText || line.text.trim() === ""
      ? line.text
      : `${indentUnit.repeat(Math.max(0, indent))}${line.text.slice(leadingLength)}`;
    output.push(replacement);

    for (let column = 0; column < lineCode.length; column += 1) {
      const position = globalOffset + column;
      const character = lineCode[column]!;
      if (character === "(" || character === "[") {
        const pair = pairAtOpen.get(position);
        if (pair) delimiterStack.push({
          delimiter: character,
          multiline: pair.closeLine > pair.openLine,
          indent
        });
      } else if (character === ")" || character === "]") {
        if (pairAtClose.has(position) && delimiterStack.length > 0) delimiterStack.pop();
      }
    }

    let opens = 0;
    let closes = 0;
    for (let column = 0; column < lineCode.length; column += 1) {
      if(!unquotedBraces.has(globalOffset+column))continue;
      if(lineCode[column]==="{")opens+=1;else closes+=1;
    }
    for (let index = 0; index < closes; index += 1) braceIndents.pop();
    for (let index = 0; index < opens; index += 1) braceIndents.push(indent);
    globalOffset += line.text.length + (lineIndex < lines.length - 1 ? 1 : 0);
  }

  return output.join("\n");
};

// Moving a delimiter can leave a comment on its own line, which may end a
// logical statement after a blank line. Recheck that boundary on the actual
// replacement and compare unmasked comments before returning the edit.
const preservesSewingStatementAndComments = (source: string, replacement: string): boolean => {
  if (!/\/[/*]|\n[ \t]*\n/.test(source)) return true;
  const projected = createLogicalStatementSourceMap({ normalizedSource: replacement, sourceRevision: 0 });
  if (projected.invalidContinuationLines.length || projected.statements.length !== 1) return false;
  const { range } = projected.statements[0]!;
  if (range.from !== 0 || range.to !== replacement.length) return false;
  const before = scanDslSource(source).lines.flatMap(line => line.comments);
  const after = projected.lexicalLines.flatMap(line => line.comments);
  return before.length === after.length && before.every((comment, index) =>
    comment.kind === after[index]!.kind && comment.text === after[index]!.text
  );
};

const applyStatementFormatting = (
  source: string,
  statement: LogicalStatement,
  initialBlockDepth: number,
  options: DslFormattingOptions,
  invalidContinuationLines: ReadonlySet<number>,
  sewing: SewingParse
): string | null => {
  const statementText = source.slice(statement.range.from, statement.range.to);
  if (!isSafeStatement(statement, statementText, invalidContinuationLines)) return null;
  const edits = canonicalCallEdits(statementText, options, initialBlockDepth, sewing);
  if (!edits) return null;
  const canonical = applyLocalEdits(statementText, edits);
  const canonicalLines = scanDslSource(canonical).lines;
  const canonicalCode = canonicalLines.map((line) => line.code).join("\n");
  const canonicalStarts = lineStartsFor(canonical);
  const canonicalPairs = delimiterPairsFor(canonicalCode, canonicalStarts);
  const containsBlock=scanDslNesting(canonicalCode).unquotedBracePositions.length>0;
  const continuationLines = new Set<number>();
  if (!containsBlock) {
    for (let lineIndex = 1; lineIndex < canonicalLines.length; lineIndex += 1) {
      const line = canonicalLines[lineIndex]!;
      if (!line.text.trim()) continue;
      const insideMultilineDelimiter = canonicalPairs.some((pair) =>
        pair.openLine < lineIndex && pair.closeLine >= lineIndex
      );
      if (!insideMultilineDelimiter) continuationLines.add(lineIndex);
    }
  }
  const formatted = formatStatementIndentation(canonical, initialBlockDepth, options, continuationLines);
  if (formatted === statementText) return null;
  // Other statements can depend on surrounding context (e.g. a Module
  // export table). Only re-project standalone sewing declarations here.
  if (sewing && !preservesSewingStatementAndComments(statementText, formatted)) return null;
  return formatted;
};

const isNamedArgumentFragment = (code: string): boolean => {
  const args = scanCallArgs(code, { start: 0, end: code.length }, { allowOptionalKeys: true });
  return args.errors.length === 0 && args.args.length > 0 && args.args.every((arg) => arg.key !== null);
};

const recoveryBoundaryIn = (
  statement: LogicalStatement,
  lines: readonly SourceLine[]
): number | null => {
  const logicalNesting = scanDslNesting(statement.logicalText);
  if (logicalNesting.unmatchedOpeners.length === 0) return null;
  let braceDepth = 0;
  const firstLine = statement.range.startLine - 1;
  const lastLine = statement.range.endLine - 1;
  const braceCounts=braceCountsForLines(lines);
  for (let lineIndex = firstLine; lineIndex <= lastLine; lineIndex += 1) {
    const line = lines[lineIndex];
    if (!line) continue;
    const code = line.codeText.trim();
    if (
      lineIndex > firstLine &&
      !line.startsInTemplateHole &&
      braceDepth === 0 &&
      code.length > 0 &&
      !isNamedArgumentFragment(code) &&
      isUnsafeDslContinuationFragment(code)
    ) return lineIndex;
    const braces = braceCounts[lineIndex]!;
    braceDepth = Math.max(0, braceDepth + braces.opens - braces.closes);
  }
  return null;
};

const shiftedLogicalStatement = (
  statement: LogicalStatement,
  offset: number,
  lineOffset: number
): LogicalStatement => ({
  ...statement,
  range: {
    ...statement.range,
    from: statement.range.from + offset,
    to: statement.range.to + offset,
    startLine: statement.range.startLine + lineOffset,
    endLine: statement.range.endLine + lineOffset
  },
  segments: statement.segments.map((segment) => ({
    from: segment.from + offset,
    to: segment.to + offset
  })),
  continuationLines: statement.continuationLines.map((line) => line + lineOffset),
  ...(statement.templateHoleLineBreaks?{templateHoleLineBreaks:statement.templateHoleLineBreaks.map(row=>({...row,line:row.line+lineOffset,offset:row.offset+offset}))}:{}),
  ...(statement.unterminatedTemplateHole?{unterminatedTemplateHole:{line:statement.unterminatedTemplateHole.line+lineOffset,offset:statement.unterminatedTemplateHole.offset+offset}}:{})
});

/**
 * Returns source-preserving edits for a normalized nui1 document. Only
 * whitespace and safe multi-argument layout separators can change;
 * comments, values, identifiers, declarations, and source order remain authored.
 */
export const queryDslFormatting = ({
  normalizedSource,
  options,
  selectionRange
}: DslFormattingQueryInput): DslFormattingTextEdit[] => {
  if (normalizedSource.includes("\r")) return [];
  if (selectionRange && (
    selectionRange.from < 0 || selectionRange.to < selectionRange.from || selectionRange.to > normalizedSource.length
  )) return [];

  const indentOptions = {
    tabSize: Math.max(1, Math.floor(options.tabSize) || 2),
    insertSpaces: options.insertSpaces
  };
  const lines = sourceLinesFor(normalizedSource);
  const blockDepths = blockDepthBeforeLines(lines);
  const edits: DslFormattingTextEdit[] = [];
  const coveredLines = new Set<number>();
  const processSegment = (sourceOffset: number, lineOffset: number): void => {
    const segmentSource = normalizedSource.slice(sourceOffset);
    const snapshot: SourceSnapshot = { normalizedSource: segmentSource, sourceRevision: 0 };
    // The document compiler parses the authored reference grammar. Use the
    // same logical-boundary mode for formatting, including recovery segments.
    const sourceMap = createLogicalStatementSourceMap(snapshot, true);
    const segmentLines = sourceLinesFor(segmentSource);
    const invalidContinuationLines = new Set(sourceMap.invalidContinuationLines.map((line) => line + lineOffset));

    for (const [index, localStatement] of sourceMap.statements.entries()) {
      const statement = shiftedLogicalStatement(localStatement, sourceOffset, lineOffset);
      const boundary = recoveryBoundaryIn(localStatement, segmentLines);
      if (boundary !== null) {
        for (let line = statement.range.startLine; line < lineOffset + boundary + 1; line += 1) {
          coveredLines.add(line - 1);
        }
        const boundaryOffset = sourceOffset + segmentLines[boundary]!.start;
        processSegment(boundaryOffset, lineOffset + boundary);
        return;
      }

      const from = statement.range.from;
      const to = statement.range.to;
      // An interior comment belongs to the declaration even when only part of it is selected.
      for (let line = statement.range.startLine; line <= statement.range.endLine; line += 1) coveredLines.add(line - 1);
      if (selectionRange && (from < selectionRange.from || to > selectionRange.to)) continue;
      const sewing = parseSewingStatement(statement.logicalText, sourceMap.statements[index + 1]?.structural === "open");
      // Sewing header offsets require the full line to start outside comments.
      if (sewing && lines[statement.range.startLine - 1]?.startsInBlockComment) continue;
      const newText = applyStatementFormatting(
        normalizedSource,
        statement,
        blockDepths[statement.range.startLine - 1] ?? 0,
        indentOptions,
        invalidContinuationLines,
        sewing
      );
      if (newText !== null) edits.push({ range: { from, to }, newText });

    }
  };
  processSegment(0, 0);

  const indentUnit = indentOptions.insertSpaces ? " ".repeat(indentOptions.tabSize) : "\t";
  for (const [lineIndex, line] of lines.entries()) {
    if (coveredLines.has(lineIndex) || line.startsInBlockComment || line.text.trim() === "" || line.codeText.trim() !== "") continue;
    const from = line.start;
    const to = line.end;
    if (selectionRange && (from < selectionRange.from || to > selectionRange.to)) continue;
    const indent = indentUnit.repeat(blockDepths[lineIndex] ?? 0);
    const current = line.text.slice(0, indentationAtLineStart(line.text));
    if (current !== indent) edits.push({ range: { from, to: from + current.length }, newText: indent });
  }

  return edits.sort((left, right) => left.range.from - right.range.from || left.range.to - right.range.to);
};
