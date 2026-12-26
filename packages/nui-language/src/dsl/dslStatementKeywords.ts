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


/** A still-open interpolation cannot capture an independent statement.
 * The next physical line may instead be whitespace within a typed expression.
 * A bare close is especially ambiguous: it can close the hole or its
 * containing DSL block. Search only until a credible independent declaration
 * or the quoted literal's own closing delimiter establishes ownership. */
export const isTemplateHoleRecoveryBoundary = (
  line: string, followingLines: () => Iterable<string>, outerQuote: string
): boolean => {
  const trimmed = line.trim();
  const named = (value: string): boolean => {
    const candidate = value.trim();
    // Conditional headers need no space after the keyword and may place the
    // block brace on the next line or have a trailing comment.
    if (/^(?:if|for)\s*\(/.test(candidate)) return true;
    const match = /^([A-Za-z_][A-Za-z0-9_]*)[ \t]+([^\s])/.exec(candidate);
    // A keyword-shaped scalar with spaced access/operator syntax is an
    // expression operand, not a new declaration.
    return !!match && !/[+*/%<>=!&|?.#:[\]()-]/.test(match[2]!) &&
      dslStatementKeywordSpellings.some(keyword => keyword === match[1]);
  };
  if (trimmed === "}") {
    for (const fragment of followingLines()) {
      // A plain literal line may start with any keyword or be blank. Its
      // unmatched outer closing quote is evidence it belongs to the label.
      let quotes = 0;
      let firstQuote = -1;
      for (let index = 0; index < fragment.length; index += 1) {
        if (fragment[index] === "\\") { index += 1; continue; }
        if (fragment[index] === outerQuote) {
          if (firstQuote < 0) firstQuote = index;
          quotes += 1;
        }
      }
      if (quotes % 2 === 1 && firstQuote >= 0 &&
          /^\s*(?:[,)]|$)/.test(fragment.slice(firstQuote + 1))) return false;
      const code = fragment.trim();
      if (!code || code.startsWith("//") || code.startsWith("/*")) continue;
      if (/^[{}]$/.test(code) || /^}\s*else\b/.test(code)) return true;
      // Keyword-like body text with no declaration punctuation (e.g.
      // "text literal") is not a strong enough boundary after a possible
      // template close. A real declaration header is.
      if (named(code) && (/[=({:[\]]/.test(code) || /^(?:nui|layer)\s+\S+\s*$/.test(code))) return true;
    }
    return true;
  }
  if (trimmed === "{" || /^}\s*else\b/.test(trimmed)) return true;
  return named(trimmed);
};
