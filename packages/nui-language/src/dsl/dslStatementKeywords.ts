import { sewingKeywords } from "./dslSewingSyntax";
import { tokenizeScalarExpression } from "../scalars/expressionTokenizer";

/**
 * Statement-leading spellings accepted by the nui parser.
 *
 * This leaf module is the shared authority for parser dispatch, editor
 * completion, and multiline-continuation containment. Keep the list here
 * rather than duplicating parser keywords in editor/source-map helpers.
 */
export const dslStatementKeywords = {
  ...sewingKeywords,
  version: "nui",
  for: "for",
  place: "place",
  layer: "layer",
  extract: "extract",
  transformCopy: "transformCopy",
  layout: "layout",
  print: "print",
  svg: "svg",
  conditional: "if",
  constDeclaration: "const",
  carry: "carry",
  next: "next",
  reverseStatement: "reverse",
  edge: "edge",
  extend: "extend",
  move: "move",
  mirrorMove: "mirrorMove",
  point: "point",
  line: "line",
  path: "path",
  curve: "curve",
  arc: "arc",
  text: "text",
  image: "image",
  group: "group",
  namespace: "namespace",
  apply: "apply",
  example: "example",
  module: "module",
  record: "record",
  style: "style",
  instance: "instance",
  import: "import",
  export: "export"
} as const;

const dslStatementKeywordSpellings = Object.values(dslStatementKeywords);

/** Statement keywords offered by the editor. Keep this derived from the
 * parser-owned keyword table so newly supported statement forms stay aligned
 * across parsing, continuation safety, and completion. */
export const dslStatementKeywordCompletions = dslStatementKeywordSpellings;

export type DslContinuationSafetyOptions = {
  /**
   * The outer `module M(...)` parameter list permits `name: type = default`.
   * Keep this opt-in so tolerant authoring and ordinary call containment retain
   * the stricter SAY-92 assignment boundary by default.
   */
  allowModuleParameterFragment?: boolean;
};

const moduleParameterFragmentPattern = /^[^\s"'#=()[\]{},;:?]+\??\s*:/;

/**
 * Shared fail-closed check for code encountered while proving that an open
 * call/list continues across a blank-line boundary.
 *
 * Named argument fragments such as `y: 20` are safe. Structural fragments,
 * assignment-like statements, semicolon-separated code, and parser-owned
 * top-level statement starts are containment barriers. The one contextual
 * exception is a module parameter row, where `=` introduces a default value.
 */
export const isUnsafeDslContinuationFragment = (
  fragment: string,
  options: DslContinuationSafetyOptions = {}
) => {
  const trimmed = fragment.trim();
  if (!trimmed) return false;
  if (/[{};]/.test(trimmed)) return true;

  const moduleParameterFragment =
    options.allowModuleParameterFragment === true &&
    moduleParameterFragmentPattern.test(trimmed);

  if (/(^|[^=!<>])=([^=]|$)/.test(trimmed) && !moduleParameterFragment) return true;
  const leadingKeyword = /^[A-Za-z_][A-Za-z0-9_]*/.exec(trimmed)?.[0];
  // The new statement words were already legal scalar and argument names.
  // A bare operand, property or indexed read must still continue the RHS.
  if (leadingKeyword && Object.hasOwn(sewingKeywords, leadingKeyword)) {
    return trimmed === leadingKeyword || independentTemplateRecoveryHeader(trimmed, () => false);
  }
  return !moduleParameterFragment &&
    leadingKeyword !== undefined &&
    dslStatementKeywordSpellings.some((keyword) => keyword === leadingKeyword);
};

/**
 * A block-opening `{` immediately after a proven closing delimiter belongs to
 * valid headers such as `module M(...) {` / `if (...) {`. Everything else
 * uses the same fail-closed continuation rule.
 */
export const isUnsafeDslPostDelimiterFragment = (fragment: string) => {
  const trimmed = fragment.trim();
  if (!trimmed || trimmed === "{") return false;
  return isUnsafeDslContinuationFragment(fragment);
};

export const calculationOnlyInstanceHead = /^const\s+instance(?=\s|$)/u;

/** Reuse ordinary instance completion without moving any source offsets. */
export const instanceCompletionLine = (code: string): string => {
  const trimmed = code.trimStart();
  if (!calculationOnlyInstanceHead.test(trimmed)) return code;
  const end = code.length - trimmed.length + "const".length;
  return " ".repeat(end) + code.slice(end);
};


/** Use the canonical typed-expression lexer to distinguish a keyword
 * used as an operand from an adjacent independent statement header. An
 * adjacent value/name token cannot continue an ordinary scalar expression.
 * The few bare block/call shapes have their own established delimiters. */
const independentTemplateRecoveryHeader = (line: string, opensOnNextLine: () => boolean): boolean => {
  const candidate = line.trim();
  const match = /^([A-Za-z_][A-Za-z0-9_]*)/.exec(candidate);
  if (!match || !dslStatementKeywordSpellings.some(value => value === match[1])) return false;
  const keyword = match[1]!;
  const rest = candidate.slice(keyword.length).trimStart();
  const k = dslStatementKeywords;
  if (keyword === k.conditional && rest.startsWith("(")) return true;
  if (keyword === k.example && (rest.startsWith("{") ||
      rest.startsWith("[") && (/\]\s*\{/.test(rest) || opensOnNextLine()) ||
      !rest && opensOnNextLine())) return true;
  if (keyword === k.export && rest.startsWith("{")) return true;
  if (/^\[.*\]\s*\(/.test(rest)) return true;
  const scan = tokenizeScalarExpression(candidate, {start:0,end:candidate.length}, {rolePostfix:true});
  const second = scan.tokens[1];
  return second?.kind === "reference" || second?.kind === "literal" || second?.kind === "geometryProperty";
};

const firstOuterQuoteOnLine = (fragment: string, outerQuote: string): number => {
  for (let index = 0; index < fragment.length; index += 1) {
    if (fragment[index] === "\\") { index += 1; continue; }
    if (fragment[index] === outerQuote) return index;
  }
  return -1;
};
const outerLiteralClosesOnLine = (fragment: string, outerQuote: string): boolean => {
  const first = firstOuterQuoteOnLine(fragment, outerQuote);
  if (first < 0) return false;
  const tail=fragment.slice(first + 1).trimStart();
  if (/^[,+)]/.test(tail)) return true;
  // An opening quote at the end of a recognizable declaration line is
  // not proof that a preceding malformed template owns that declaration.
  return !tail && !independentTemplateRecoveryHeader(fragment.slice(0,first),()=>false);
};
/** Once a possible hole close is reached, only a provable first outer quote
 * determines whether following physical lines belong to the malformed string.
 * A declaration-shaped line without quotes could itself be literal text. */
export const templateLiteralClosureAfterBreak = (lines: Iterable<string>, outerQuote: string): boolean => {
  for (const fragment of lines) {
    if (firstOuterQuoteOnLine(fragment, outerQuote) >= 0) return outerLiteralClosesOnLine(fragment, outerQuote);
  }
  return false;
};
const structureWithoutTrailingComment = (line: string) =>
  line.trim().replace(/\s*(?:\/\/.*|\/\*.*?\*\/\s*)$/, "").trim();
const followingOpensBlock = (lines: Iterable<string>): boolean => {
  for (const fragment of lines) {
    const code = structureWithoutTrailingComment(fragment);
    if (code) return code === "{";
  }
  return false;
};

/** A still-open interpolation may not capture an independent statement.
 * A bare close can close the template or its containing DSL block. Look ahead
 * through literal/blank lines only until an independently recognizable header
 * or the outer literal's closing delimiter establishes ownership. */
export const isTemplateHoleRecoveryBoundary = (
  line: string, followingLines: () => Iterable<string>, outerQuote: string
): boolean => {
  const trimmed = line.trim();
  const structural = structureWithoutTrailingComment(trimmed);
  if (structural === "}" && !outerLiteralClosesOnLine(trimmed, outerQuote)) {
    // A quote on the remainder of a comment-shaped line is part of that
    // possible literal; otherwise search subsequent physical lines for the
    // first closing quote, without consuming real independently quoted code.
    if (firstOuterQuoteOnLine(trimmed,outerQuote)>=0) return true;
    return !templateLiteralClosureAfterBreak(followingLines(), outerQuote);
  }
  if (structural === "{" || /^}\s*else\b/.test(structural)) return true;
  return independentTemplateRecoveryHeader(trimmed, () => followingOpensBlock(followingLines()));
};
