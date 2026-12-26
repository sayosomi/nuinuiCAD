/**
 * Statement-leading spellings accepted by the nui parser.
 *
 * This leaf module is the shared authority for parser dispatch, editor
 * completion, and multiline-continuation containment. Keep the list here
 * rather than duplicating parser keywords in editor/source-map helpers.
 */
export const dslStatementKeywords = {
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


/** Recognize a positive independent statement header, not just a leading
 * keyword. All authored declaration forms share the name + assignment/type/
 * call/block delimiters; a scalar operand can itself have a keyword name.
 * Statement-specific bare forms use the parser-owned keyword vocabulary. */
const independentTemplateRecoveryHeader = (line: string, opensOnNextLine: () => boolean): boolean => {
  const candidate = line.trim();
  const match = /^([A-Za-z_][A-Za-z0-9_]*)/.exec(candidate);
  if (!match) return false;
  const keyword = match[1]!;
  if (!dslStatementKeywordSpellings.some(value => value === keyword)) return false;
  const suffix = candidate.slice(keyword.length);
  const rest = suffix.trimStart();
  const k = dslStatementKeywords;
  if (keyword === k.version) return /^\s+\d+(?:\s|$)/.test(suffix);
  if (keyword === k.conditional) return rest.startsWith("(");
  if (keyword === k.for) return /^[^\s]+\s+in\s+/.test(rest) || rest.startsWith("(");
  if (keyword === k.import) return /^\s+["']/.test(suffix);
  if (keyword === k.export) return rest.startsWith("{") || independentTemplateRecoveryHeader(rest, opensOnNextLine) || /^\s+@?[^\s]+::/.test(suffix);
  if (keyword === k.example) return rest.startsWith("{") || (!rest && opensOnNextLine());
  if (keyword === k.constDeclaration && /^instance\s+/.test(rest)) {
    return independentTemplateRecoveryHeader(rest, opensOnNextLine);
  }
  // Bare endpoint/edit calls are distinct from a scalar indexed value.
  if (/^\[.*\]\s*\(/.test(rest)) return true;
  if (!/^\s/.test(suffix)) return false;
  const name = /^(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s"'#=()[\]{},;:@+*/%^<>!&|?-]+)/.exec(rest);
  if (!name) return false;
  const afterName = rest.slice(name[0].length).trimStart().replace(/^\[[^\]]*\]\s*/, "");
  if (/^(?:=(?!=)|:(?!:)|\(|\{)/.test(afterName)) return true;
  if (afterName && !afterName.startsWith("//") && !afterName.startsWith("/*")) return false;
  return keyword === k.layer || ([k.namespace,k.module,k.record,k.style,k.layout] as readonly string[]).includes(keyword) && opensOnNextLine();
};

const outerLiteralClosesOnLine = (fragment: string, outerQuote: string): boolean => {
  let quotes = 0;
  let firstQuote = -1;
  for (let index = 0; index < fragment.length; index += 1) {
    if (fragment[index] === "\\") { index += 1; continue; }
    if (fragment[index] === outerQuote) {
      if (firstQuote < 0) firstQuote = index;
      quotes += 1;
    }
  }
  return quotes % 2 === 1 && firstQuote >= 0 && /^\s*(?:[,)]|$)/.test(fragment.slice(firstQuote + 1));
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
    const after = Array.from(followingLines());
    for (let index = 0; index < after.length; index += 1) {
      const fragment = after[index]!;
      if (outerLiteralClosesOnLine(fragment, outerQuote)) return false;
      const code = structureWithoutTrailingComment(fragment);
      if (!code) continue;
      if (/^[{}]$/.test(code) || /^}\s*else\b/.test(code)) return true;
      if (independentTemplateRecoveryHeader(code, () => followingOpensBlock(after.slice(index + 1)))) return true;
    }
    return true;
  }
  if (structural === "{" || /^}\s*else\b/.test(structural)) return true;
  return independentTemplateRecoveryHeader(trimmed, () => followingOpensBlock(followingLines()));
};
