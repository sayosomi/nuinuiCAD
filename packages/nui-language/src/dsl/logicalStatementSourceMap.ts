import { matchingDslDelimiter, scanDslNesting } from "./dslArgScanner";
import {
  dslStatementKeywordCompletions,
  isUnsafeDslContinuationFragment,
  isUnsafeDslPostDelimiterFragment
} from "./dslStatementKeywords";
import { scanDslSource, type DslLexedLine } from "./dslTokens";
import { parseDslTypedDeclarationStatement } from "./dslDeclarationParser";
import { splitDslTopLevelSpans } from "./dslParameterSpanScanner";
import { parseDslNextStatement } from "./dslNextParser";
import { parseScalarExpression } from "../scalars/expressionParser";
import { tokenizeScalarExpression, type ScalarExpressionToken } from "../scalars/expressionTokenizer";

export type SourceRevision = number;

export type SourceSnapshot = {
  normalizedSource: string;
  sourceRevision: SourceRevision;
};

export type DocumentRange = {
  from: number;
  to: number;
  startLine: number;
  endLine: number;
  sourceRevision: SourceRevision;
};

export type DslPhysicalSegment = { from: number; to: number };

export type DslPhysicalSpan = {
  segments: readonly DslPhysicalSegment[];
  sourceRevision: SourceRevision;
};

export type LogicalStatement = {
  logicalText: string;
  range: DocumentRange;
  /** Each source fragment is a real physical-code interval, in logical order. */
  segments: readonly DslPhysicalSegment[];
  continuationLines: readonly number[];
  structural: "open" | "close" | "else" | null;
  physicalNewlineInString?: { line: number; offset: number };
  templateHoleLineBreaks?: readonly {line:number;offset:number;logicalOffset:number}[];
  unterminatedTemplateHole?: {line:number;offset:number};
};

export type LogicalStatementSourceMap = {
  sourceRevision: SourceRevision;
  source: string;
  lexicalLines: readonly DslLexedLine[];
  unterminatedBlockComment: { line: number; column: number } | null;
  statements: readonly LogicalStatement[];
  invalidContinuationLines: readonly number[];
};

export type SourceMapResult<T> = { ok: true; value: T } | { ok: false; reason: "revision-mismatch" };

/** Maps a logical offset to a real source position. A normalized continuation
 * separator is associated with the preceding || following physical fragment. */
export const logicalOffsetToPhysical = (
  map: LogicalStatementSourceMap,
  statement: LogicalStatement,
  logicalOffset: number,
  association: -1 | 1 = 1
): number | null => {
  if (statement.range.sourceRevision !== map.sourceRevision || logicalOffset < 0 || logicalOffset > statement.logicalText.length) return null;
  let logicalStart = 0;
  for (const [index, segment] of statement.segments.entries()) {
    const text = map.source.slice(segment.from, segment.to);
    const logicalEnd = logicalStart + text.length;
    if (logicalOffset >= logicalStart && logicalOffset <= logicalEnd) return segment.from + logicalOffset - logicalStart;
    if (logicalOffset === logicalEnd + 1 && index < statement.segments.length - 1) {
      return association < 0 ? segment.to : statement.segments[index + 1].from;
    }
    logicalStart = logicalEnd + 1;
  }
  return null;
};

/** Inverse of logicalOffsetToPhysical: maps a real source position to its
 * logical offset. Positions that fall outside every physical fragment (a
 * trailing comment, a full-line comment inside an open call, || trimmed
 * continuation-line indentation) have no logical counterpart && return null. */
export const physicalToLogicalOffset = (
  map: LogicalStatementSourceMap,
  statement: LogicalStatement,
  physicalOffset: number
): number | null => {
  if (statement.range.sourceRevision !== map.sourceRevision) return null;
  let logicalStart = 0;
  for (const segment of statement.segments) {
    const length = segment.to - segment.from;
    if (physicalOffset >= segment.from && physicalOffset <= segment.to) return logicalStart + (physicalOffset - segment.from);
    logicalStart += length + 1;
  }
  return null;
};

const lineStarts = (source: string) => {
  const starts = [0];
  for (let index = 0; index < source.length; index += 1) if (source[index] === "\n") starts.push(index + 1);
  return starts;
};

const lineIndexAt = (starts: readonly number[], position: number) => {
  let low = 0;
  let high = starts.length - 1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    if (starts[middle]! <= position) low = middle + 1;
    else high = middle - 1;
  }
  return Math.max(0, high);
};

const codeSourceFor = (lexicalLines: readonly DslLexedLine[]) =>
  lexicalLines.map((line) => line.code).join("\n");

/** Restore only real physical newlines in a normalized statement. Each
 * synthetic separator stays one UTF-16 code unit, so all parser spans remain
 * in the same coordinate system. Comment-separated same-line fragments are
 * not newlines. */
export const logicalTextWithPhysicalNewlines = (source: string, logical: LogicalStatement): string =>
  logical.segments.map((segment, index) => {
    if (index === 0) return source.slice(segment.from, segment.to);
    const prior = logical.segments[index - 1]!;
    const separator = source.slice(prior.to, segment.from).includes("\n") ? "\n" : " ";
    return separator + source.slice(segment.from, segment.to);
  }).join("");

/** Own a real substatement inside a logical statement without inventing
 * bytes, offsets, or one-line identities for distinct declarations. */
export const logicalSubstatement = (
  map: LogicalStatementSourceMap, statement: LogicalStatement, span: { start: number; end: number }
): LogicalStatement | null => {
  const physical = physicalSpanForLogicalRange(map, statement, span);
  const first = physical?.segments[0];
  const last = physical?.segments.at(-1);
  if (!physical || !first || !last) return null;
  const prefixLine = (position: number) =>
    statement.range.startLine + (map.source.slice(statement.range.from, position).match(/\n/g)?.length ?? 0);
  const startLine = prefixLine(first.from), endLine = prefixLine(last.to);
  return {
    logicalText: statement.logicalText.slice(span.start, span.end),
    range: { from: first.from, to: last.to, startLine, endLine, sourceRevision: map.sourceRevision },
    segments: physical.segments,
    continuationLines: statement.continuationLines.filter(line => line >= startLine && line < endLine),
    structural: null
  };
};

const structuralKind = (code: string): LogicalStatement["structural"] => {
  const trimmed = code.trim();
  if (trimmed === "{") return "open";
  if (trimmed === "}") return "close";
  if (trimmed === "} else {") return "else";
  return null;
};

const isRegularModuleExportContinuation = (code: string): boolean =>
  /^\s*(?:$|\}\s*$|(?:layer\s+)?[\p{L}_][\p{L}\p{N}_]*\s*:(?!:))/u.test(code);

// An invalid entry can still belong to a closed table. Prove the closing
// brace before accepting malformed fragments, and never cross independent
// statements or structural boundaries to find it.
// A direct const can also be a normal Module-body statement after an
// unclosed table. Only fold it into the table when both the table close
// and a distinct enclosing close are still available.
const closedDirectConstExportEnd = (lines: readonly DslLexedLine[], start: number, exportDepth: number): number => {
  let depth = exportDepth;
  for (let i = start; i < lines.length; i += 1) {
    const code = lines[i]!.codeText;
    if (/^\s*(?:export\s+)?module\s/.test(code)) return -1;
    depth += valueControlFlowBraceDelta(code);
    if (depth > 0) continue;
    if (depth !== 0 || !code.trimEnd().endsWith("}")) return -1;
    let outerDepth = 0;
    for (let j = i + 1; j < lines.length; j += 1) {
      const next = lines[j]!.codeText;
      if (outerDepth === 0 && /^\s*(?:export\s+)?module\s/.test(next)) return -1;
      outerDepth += valueControlFlowBraceDelta(next);
      if (outerDepth < 0) return i;
    }
    return -1;
  }
  return -1;
};

const moduleExportLayerShorthand = /^\s*layer\s+[\p{L}_][\p{L}\p{N}_]*\s*(?:,|$)/u;

// A malformed fragment can still belong to the table. Refuse independent
// DSL statements and unquoted structure, but leave entry validity to the
// canonical export parser once the physical delimiter has been proved.
const mayOwnModuleExportFragment = (fragment: string): boolean => {
  const structural = fragment.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, "#");
  return !/[{}]/.test(structural) && (
    isRegularModuleExportContinuation(fragment) ||
    /^\s*[\p{L}_][\p{L}\p{N}_]*\s*,?\s*$/u.test(fragment) ||
    moduleExportLayerShorthand.test(fragment) ||
    !isUnsafeDslContinuationFragment(structural)
  );
};

const closedModuleExportRecoveryEnd = (
  lines: readonly DslLexedLine[], start: number
): number => {
  let containsAmbiguousLayer = false;
  for (let index = start; index < lines.length; index += 1) {
    const line = lines[index]!;
    const code = line.codeText.trimEnd();
    if (line.unterminatedQuote) return -1;
    const spans = splitDslTopLevelSpans(code, { start: 0, end: code.length }, ",");
    const direct = spans.findIndex(span => /^const\s/.test(code.slice(span.start, span.end)));
    if (direct >= 0) {
      // The prefix need not be grammatical (e.g. an empty comma span).
      // It must not cross an independent statement, and a direct const
      // still needs proof of a table close and distinct enclosing close.
      if (!spans.slice(0, direct).every(span => mayOwnModuleExportFragment(code.slice(span.start, span.end)))) return -1;
      return closedDirectConstExportEnd(lines, index, 1);
    }
    const closes = code.endsWith("}") && valueControlFlowBraceDelta(code) === -1;
    const fragment = closes ? code.slice(0, -1) : code;
    const layerShorthand = moduleExportLayerShorthand.test(fragment);
    // With no comma or inline closing brace this could instead be the next
    // independently authored Layer declaration. Do not spend the Module's
    // only closing brace to rescue that interpretation, even in flat source.
    containsAmbiguousLayer ||= layerShorthand && !closes && !fragment.includes(",");
    if (!mayOwnModuleExportFragment(fragment)) return -1;
    if (closes) {
      if (!containsAmbiguousLayer) return index;
      let remainingDepth = 0;
      for (let later = index + 1; later < lines.length; later += 1) {
        remainingDepth += valueControlFlowBraceDelta(lines[later]!.codeText);
        if (remainingDepth < 0) return index;
      }
      return -1;
    }
  }
  return -1;
};

const isTypedDeclarationValueControlFlowStart = (code: string): boolean =>
  /^\s*(?:export\s+)?(?:const|let)\b[\s\S]*=\s*(?:if\s*\(|match\b|for\s+[A-Za-z_][A-Za-z0-9_]*\s+in\s+[^{}]+\{)/.test(code);

const isImmutableCarryNextValueMatchStart = (code: string): boolean =>
  /^\s*next\s+[A-Za-z_][A-Za-z0-9_]*\s*=\s*match\b/.test(code);

const isTypedDeclarationValueControlFlowTrailingEquals = (code: string): boolean =>
  /^\s*(?:export\s+)?(?:const|let)\b[\s\S]*=\s*$/.test(code);

/** Counts only value-control-flow braces. This is deliberately local to the
 * value continuation path; ordinary DSL block ownership and the
 * shared call/list scanner remain parenthesis/bracket based. */
const valueControlFlowBraceDelta = (code: string): number => {
  let delta = 0;
  let quote: string | null = null;
  for (let index = 0; index < code.length; index += 1) {
    const character = code[index]!;
    if (quote) {
      if (character === quote) {
        let backslashCount = 0;
        for (let previous = index - 1; previous >= 0 && code[previous] === "\\"; previous -= 1) {
          backslashCount += 1;
        }
        if (backslashCount % 2 === 0) quote = null;
      }
      continue;
    }
    if (character === "\"" || character === "'") {
      quote = character;
      continue;
    }
    if (character === "{") delta += 1;
    else if (character === "}") delta -= 1;
  }
  return delta;
};

const hasUnquotedOpeningBrace = (code: string): boolean => {
  let quote: string | null = null;
  for (let index = 0; index < code.length; index += 1) {
    const character = code[index]!;
    if (quote) {
      if (character === quote) {
        let backslashCount = 0;
        for (let previous = index - 1; previous >= 0 && code[previous] === "\\"; previous -= 1) {
          backslashCount += 1;
        }
        if (backslashCount % 2 === 0) quote = null;
      }
      continue;
    }
    if (character === "\"" || character === "'") {
      quote = character;
      continue;
    }
    if (character === "{") return true;
  }
  return false;
};

const isStatementForHeaderWithoutInlineBlock = (code: string): boolean =>
  /^\s*for\s+[A-Za-z_][A-Za-z0-9_]*\s+in\s+\S/.test(code) && !hasUnquotedOpeningBrace(code);

const isCarryClauseStart = (code: string): boolean => /^\s*carry\b/.test(code);

/** Outer declaration syntax stays owned by the declaration parsers. */
const bareRhsFor = (code: string): string | null => {
  const text = code.trim().replace(/^export\s+/, "");
  if (/^const\s/.test(text)) {
    const parsed = parseDslTypedDeclarationStatement(text);
    return parsed.statement && !parsed.diagnostics.some(d => d.code === "missing-declaration-initializer")
      ? parsed.statement.initializer : null;
  }
  if (/^next\s/.test(text)) {
    const parsed = parseDslNextStatement(text);
    return parsed.statement && text.includes("=") ? parsed.statement.expression : null;
  }
  return null;
};

const binaryToken = (token: ScalarExpressionToken | undefined): token is Extract<ScalarExpressionToken, { kind: "operator" }> =>
  token?.kind === "operator" && token.value !== "!";

const completeExpression = (text: string, authoredRoles?: true) =>
  parseScalarExpression(text, { start: 0, end: text.length }, { allowOpaqueNamedCalls: true, rolePostfix: authoredRoles }).ast !== null;

/** Uses expression tokens, including word boundaries, rather than matching
 * operator-looking text inside literals, references, or comments. */
const bareContinuation = (rhs: string, candidate: string, matchesDeclarationPrefix: boolean, authoredRoles?: true): boolean => {
  const current = tokenizeScalarExpression(rhs, { start: 0, end: rhs.length }, { rolePostfix: authoredRoles });
  if (current.error) return false;
  const last = current.tokens.at(-1);
  const trailingBinary = binaryToken(last) && completeExpression(rhs.slice(0, last.span.start), authoredRoles);
  const operandExpected = rhs.trim() === "" || trailingBinary;
  if (!operandExpected && !completeExpression(rhs, authoredRoles)) return false;
  const next = tokenizeScalarExpression(candidate, { start: 0, end: candidate.length }, { rolePostfix: authoredRoles });
  const [first, second] = next.tokens;
  // Check real tokens, so quoted punctuation never becomes a structural
  // boundary. The shared keyword owner still decides statement starts.
  if (next.tokens.some(token => token.kind === "leftBrace" || token.kind === "rightBrace") ||
    (first?.kind === "literal" && first.literal.kind === "choice" &&
      !first.choiceMarker && isUnsafeDslContinuationFragment(first.literal.raw)) ||
    (first?.kind === "reference" && (
      second?.kind === "literal" || second?.kind === "reference" || second?.kind === "geometryProperty" ||
      ((second || next.error) && isUnsafeDslContinuationFragment(candidate))
    ))) return false;
  if (!operandExpected) return matchesDeclarationPrefix && binaryToken(first) && next.tokens.length > 1 &&
    next.error === null;
  // Never pull an independent statement, assignment, or structural fragment
  // into an unfinished RHS. Value-control-flow headers use the existing path.
  if (!first) return candidate.startsWith("@");
  if (first.kind === "operator") return next.tokens.length > 1 &&
    (first.value === "+" || first.value === "-" || first.value === "!");
  if (first.kind === "literal" && first.literal.kind === "choice") {
    // A call/choice is an expression; an unknown statement-leading word with
    // unrelated following tokens is not. Keep incomplete calls editable.
    return next.tokens[1]?.kind === "leftParen" || completeExpression(candidate, authoredRoles);
  }
  return first.kind === "literal" || first.kind === "reference" || first.kind === "geometryProperty" ||
    first.kind === "leftParen" || first.kind === "leftBracket" || candidate.startsWith("@");
};

/**
 * A blank line is harmless only when the currently-open outer delimiter has a
 * real matching closer later in the same safe statement envelope. This is the
 * strict-parser counterpart of dslCallAuthoringContext's tolerant recovery:
 * both use the shared nesting/delimiter scanner and continuation safety rules.
 */
const canContinueAcrossBlank = (
  codeSource: string,
  lexicalLines: readonly DslLexedLine[],
  starts: readonly number[],
  cursor: number,
  nesting: ReturnType<typeof scanDslNesting>,
  allowModuleParameterFragments: boolean
) => {
  const opener = nesting.unmatchedOpeners[0];
  if (!opener) return false;
  const closePhysical = matchingDslDelimiter(codeSource, opener.index);
  if (closePhysical < 0) return false;
  const closeLine = lineIndexAt(starts, closePhysical);

  for (let index = cursor + 1; index <= closeLine; index += 1) {
    const candidate = lexicalLines[index];
    if (!candidate) return false;
    // Preserve SAY-92's fail-closed boundary: a comment-only physical line
    // beyond the blank does not prove that later code belongs to this call.
    if (candidate.codeText.trim() === "" && candidate.text.trim() !== "") return false;
    if (structuralKind(candidate.codeText) !== null) return false;

    const lineStart = starts[index]!;
    const lineEnd = starts[index + 1] ?? codeSource.length;
    const codeBeforeClose = index === closeLine
      ? codeSource.slice(lineStart, closePhysical)
      : codeSource.slice(lineStart, lineEnd);
    if (isUnsafeDslContinuationFragment(codeBeforeClose, {
      allowModuleParameterFragment: allowModuleParameterFragments
    })) return false;
  }

  const closeLineEnd = starts[closeLine + 1] ?? codeSource.length;
  return !isUnsafeDslPostDelimiterFragment(
    codeSource.slice(closePhysical + 1, closeLineEnd)
  );
};

/**
 * Derived projection only. Callers retain ownership of the normalized source &&
 * revision; all multi-line parsing clients must consume this projection rather
 * than reimplementing continuation recognition.
 */
export const createLogicalStatementSourceMap = (snapshot: SourceSnapshot, authoredRoles?: true): LogicalStatementSourceMap => {
  if (snapshot.normalizedSource.includes("\r")) {
    throw new Error("logicalStatementSourceMap requires LF-normalized source.");
  }
  const source = snapshot.normalizedSource;
  const lines = source.split("\n");
  const lexical = scanDslSource(source);
  const lexicalLines = lexical.lines;
  const codeSource = codeSourceFor(lexicalLines);
  const starts = lineStarts(source);
  const statements: LogicalStatement[] = [];
  const invalidContinuationLines: number[] = [];

  for (let index = 0; index < lines.length; index += 1) {
    const firstLine = index;
    const first = lexicalLines[index]!;
    const firstStructural = structuralKind(first.codeText);
    if (firstStructural) {
      statements.push({
        logicalText: first.codeText,
        range: { from: starts[index], to: starts[index] + lines[index].length, startLine: index + 1, endLine: index + 1, sourceRevision: snapshot.sourceRevision },
        segments: first.codeSegments.map((segment) => ({ from: starts[index] + segment.start, to: starts[index] + segment.end })),
        continuationLines: [],
        structural: firstStructural
      });
      continue;
    }

    const fragments: string[] = [];
    const segments: DslPhysicalSegment[] = [];
    const continuationLines: number[] = [];
    let valueControlFlowContinuation = isTypedDeclarationValueControlFlowStart(first.codeText) ||
      isImmutableCarryNextValueMatchStart(first.codeText);
    let awaitingValueControlFlowHeader = !valueControlFlowContinuation && isTypedDeclarationValueControlFlowTrailingEquals(first.codeText);
    let valueControlFlowBraceDepth = 0;
    let statementForCarryContinuation = false;
    const moduleExportBlock = /^\s*export\s*\{/.test(first.codeText);
    let moduleExportDepth = 0;
    let moduleExportRecoveryEnd = -1;
    let cursor = index;
    let physicalNewlineInString: LogicalStatement["physicalNewlineInString"];
    const templateHoleLineBreaks:NonNullable<LogicalStatement["templateHoleLineBreaks"]>[number][]=[];
    let logicalLength=0;
    let unterminatedTemplateHole:LogicalStatement["unterminatedTemplateHole"];
    while (true) {
      const line = lexicalLines[cursor]!;
      // Full-line comments and safely-contained blank lines contribute no
      // logical code fragment, but remain inside the statement's physical line
      // range. Real code segments keep their exact physical offsets.
      const isCommentOnlyLine = line.codeText.trim() === "" && line.text.trim() !== "";
      if (!isCommentOnlyLine && line.codeText.trim()) {
        for (const codeSegment of line.codeSegments) {
          const segmentText = codeSegment.text;
          const leading = segmentText.length - segmentText.trimStart().length;
          const trailing = segmentText.length - segmentText.trimEnd().length;
          if (leading >= segmentText.length - trailing) continue;
          // Preserve ordinary single-fragment lines verbatim so existing
          // line-relative parser spans remain stable. Comment-separated
          // fragments use the same normalized separator as continuations.
          const fragment=segmentText.slice(leading, segmentText.length - trailing);
          logicalLength+=fragment.length+(fragments.length?1:0);
          fragments.push(fragment);
          segments.push({
            from: starts[cursor] + codeSegment.start + leading,
            to: starts[cursor] + codeSegment.end - trailing
          });
        }
      }

      const lineEnd = starts[cursor]! + line.text.length;
      if(line.unterminatedTemplateHole){const {line:holeLine,column}=line.unterminatedTemplateHole;
        unterminatedTemplateHole={line:holeLine,offset:starts[holeLine-1]!+column-1};
        break;
      }
      if(line.templateLiteralContinues){
        physicalNewlineInString??={line:cursor+1,offset:lineEnd};
        continuationLines.push(cursor+1);
        cursor+=1;
        continue;
      }
      if(line.templateHoleContinues){
        templateHoleLineBreaks.push({line:cursor+1,offset:lineEnd,logicalOffset:logicalLength});
        continuationLines.push(cursor+1);
        cursor+=1;
        continue;
      }
      // A continued template whose hole closed but whose outer string still
      // crosses a physical boundary is invalid even if a blank line prevents
      // ordinary statement collection from continuing.
      if(line.startsInTemplateHole&&line.unterminatedQuote&&cursor+1<lines.length){
        physicalNewlineInString??={line:cursor+1,offset:lineEnd};
      }
      const nesting = scanDslNesting(codeSource, {
        start: starts[firstLine]!,
        end: lineEnd
      });
      if (valueControlFlowContinuation) valueControlFlowBraceDepth += valueControlFlowBraceDelta(line.codeText);
      if (moduleExportBlock) moduleExportDepth += valueControlFlowBraceDelta(line.codeText);
      const next = cursor + 1;
      const nextCode = next < lines.length ? lexicalLines[next]!.codeText : "";
      if (moduleExportBlock) {
        // An export table is one non-executable logical statement. Do not
        // let an unclosed table absorb the next independent declaration.
        if (moduleExportDepth <= 0 || next >= lines.length) break;
        if (next > moduleExportRecoveryEnd && !isRegularModuleExportContinuation(nextCode)) {
          const directConstAhead = /^\s*const\s/.test(nextCode) || /^\s*export\s*\{\s*const\s/.test(first.codeText);
          if (moduleExportDepth !== 1 && !directConstAhead) break;
          moduleExportRecoveryEnd = directConstAhead
            ? closedDirectConstExportEnd(lexicalLines, next, moduleExportDepth)
            : closedModuleExportRecoveryEnd(lexicalLines, next);
          if (moduleExportRecoveryEnd < next) break;
        }
        continuationLines.push(cursor + 1);
        cursor = next;
        continue;
      }
      const nextIsValueControlFlowHeader = /^\s*(?:if\s*\(|match\b|for\s+[A-Za-z_][A-Za-z0-9_]*\s+in\s+[^{}]+\{)/.test(nextCode);
      const nextIsValueMatchArm = /^\s*(?:[^\s{}]+|some\s+[^\s{}]+)\s*=>/.test(nextCode);
      const activatesValueControlFlowOnNextLine = awaitingValueControlFlowHeader && nextIsValueControlFlowHeader;
      const startsStatementForCarryContinuation =
        isStatementForHeaderWithoutInlineBlock(first.codeText) && isCarryClauseStart(nextCode);
      const continuesStatementForCarryContinuation = statementForCarryContinuation &&
        !hasUnquotedOpeningBrace(line.codeText) &&
        isCarryClauseStart(nextCode);
      const completesStatementForCarryContinuation = statementForCarryContinuation && hasUnquotedOpeningBrace(line.codeText);
      // Look through ordinary comment-only lines without absorbing them unless
      // a real continuation follows. Blank lines and documentation comments
      // remain hard boundaries for the new bare-expression rule.
      let bareNext = next;
      while (bareNext < lines.length) {
        const candidate = lexicalLines[bareNext]!;
        if (candidate.codeText.trim() || !candidate.text.trim() ||
          candidate.comments.some(comment => comment.kind === "line" && comment.text.startsWith("///"))) break;
        bareNext += 1;
      }
      const bareLine = lexicalLines[bareNext];
      const rhs = bareRhsFor(fragments.join(" "));
      const declarationIndent = /^[ \t]*/.exec(first.text)![0];
      const continuationIndent = /^[ \t]*/.exec(bareLine?.text ?? "")![0];
      const continuesBare = !valueControlFlowContinuation && !activatesValueControlFlowOnNextLine &&
        nesting.unmatchedOpeners.length === 0 && rhs !== null && !!bareLine?.codeText.trim() &&
        !bareLine.comments.some(comment => comment.kind === "line" && comment.text.startsWith("///")) &&
        bareContinuation(rhs, bareLine.codeText.trim(), continuationIndent.startsWith(declarationIndent), authoredRoles);
      if (continuesBare) {
        if (line.unterminatedQuote) physicalNewlineInString ??= { line: cursor + 1, offset: lineEnd };
        for (let skipped = cursor; skipped < bareNext; skipped += 1) continuationLines.push(skipped + 1);
        cursor = bareNext;
        awaitingValueControlFlowHeader = false;
        continue;
      }
      const continues = completesStatementForCarryContinuation
        ? false
        : startsStatementForCarryContinuation || continuesStatementForCarryContinuation
          ? true
          : valueControlFlowContinuation
            ? valueControlFlowBraceDepth > 0
            : awaitingValueControlFlowHeader && nesting.unmatchedOpeners.length === 0
              ? activatesValueControlFlowOnNextLine
              : nesting.unmatchedOpeners.length > 0;
      if (!continues) break;

      if (next >= lines.length) {
        invalidContinuationLines.push(cursor + 1);
        break;
      }
      const nextLine = lines[next]!;
      // A malformed quoted fragment must not consume the next named
      // declaration when its own delimiter cannot be recovered.
      if (line.unterminatedQuote || physicalNewlineInString) {
        const keyword = /^\s*([A-Za-z_][A-Za-z0-9_]*)[ \t]+\S/.exec(nextCode)?.[1];
        if (keyword && dslStatementKeywordCompletions.some(candidate => candidate === keyword)) {
          if (line.unterminatedQuote) physicalNewlineInString ??= { line: cursor + 1, offset: lineEnd };
          break;
        }
      }
      const nextIsBlank = nextLine.trim() === "";
      const nextIsStructural = structuralKind(nextCode) !== null;
      if (activatesValueControlFlowOnNextLine) {
        valueControlFlowContinuation = true;
        awaitingValueControlFlowHeader = false;
      }
      if (startsStatementForCarryContinuation) statementForCarryContinuation = true;
      const nextIsNestedValueControlFlow = nextIsValueControlFlowHeader;
      const valueControlFlowBoundary = valueControlFlowContinuation &&
        !nextIsStructural &&
        !nextIsNestedValueControlFlow &&
        !nextIsValueMatchArm &&
        (nextIsBlank || isUnsafeDslContinuationFragment(nextCode));
      const allowModuleParameterFragments =
        nesting.unmatchedOpeners.length === 1 &&
        /^\s*module(?:\s|$)/.test(lexicalLines[firstLine]!.codeText);
      if (
        valueControlFlowBoundary ||
        (!valueControlFlowContinuation && nextIsStructural) ||
        (nextIsBlank && !canContinueAcrossBlank(
          codeSource,
          lexicalLines,
          starts,
          cursor,
          nesting,
          allowModuleParameterFragments
        ))
      ) {
        // Containment boundary: structural syntax, EOF, or a blank line whose
        // later closer cannot be proven safe terminates this incomplete
        // statement without swallowing unrelated following code.
        invalidContinuationLines.push(cursor + 1);
        break;
      }
      if (line.unterminatedQuote) physicalNewlineInString ??= { line: cursor + 1, offset: lineEnd };
      continuationLines.push(cursor + 1);
      cursor = next;
    }
    index = cursor;
    statements.push({
      logicalText: fragments.join(" "),
      range: { from: starts[firstLine], to: starts[cursor] + lines[cursor].length, startLine: firstLine + 1, endLine: cursor + 1, sourceRevision: snapshot.sourceRevision },
      segments,
      continuationLines,
      structural: null,
      ...(physicalNewlineInString ? { physicalNewlineInString } : {}),
      ...(templateHoleLineBreaks.length?{templateHoleLineBreaks}:{}),
      ...(unterminatedTemplateHole?{unterminatedTemplateHole}:{})
    });
  }
  return {
    sourceRevision: snapshot.sourceRevision,
    source,
    lexicalLines,
    unterminatedBlockComment: lexical.unterminatedBlockComment,
    statements,
    invalidContinuationLines
  };
};

export const assertSourceMapRevision = <T>(
  map: LogicalStatementSourceMap,
  snapshot: SourceSnapshot,
  value: T
): SourceMapResult<T> =>
  map.sourceRevision === snapshot.sourceRevision && map.source === snapshot.normalizedSource
    ? { ok: true, value }
    : { ok: false, reason: "revision-mismatch" };

export const physicalSpanForStatement = (statement: LogicalStatement): DslPhysicalSpan => ({
  segments: statement.segments,
  sourceRevision: statement.range.sourceRevision
});

/** Projects a logical half-open range into its real physical source segments.
 * A logical separator introduced for a continuation never becomes editable
 * source; ranges which include it are represented by the neighbouring
 * physical segments instead. */
export const physicalSpanForLogicalRange = (
  map: LogicalStatementSourceMap,
  statement: LogicalStatement,
  range: { start: number; end: number }
): DslPhysicalSpan | null => {
  if (statement.range.sourceRevision !== map.sourceRevision || range.start < 0 || range.end < range.start || range.end > statement.logicalText.length) return null;
  const segments: DslPhysicalSegment[] = [];
  let logicalStart = 0;
  for (const segment of statement.segments) {
    const length = segment.to - segment.from;
    const logicalEnd = logicalStart + length;
    const from = Math.max(range.start, logicalStart);
    const to = Math.min(range.end, logicalEnd);
    if (to > from) segments.push({ from: segment.from + from - logicalStart, to: segment.from + to - logicalStart });
    logicalStart = logicalEnd + 1;
  }
  return { segments, sourceRevision: map.sourceRevision };
};
