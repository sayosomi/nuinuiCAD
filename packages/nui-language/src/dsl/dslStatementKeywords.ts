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


/** A still-open interpolation cannot capture the next independent named
 * statement. Scalar operands and the hole's own closing brace are not such
 * a boundary. */
export const isTemplateHoleRecoveryBoundary=(line:string,followingLine?:string,outerQuote?: string):boolean=>{
  const trimmed=line.trim();
  // A bare closing brace before a new statement can be the containing
  // block's close. If instead followed by literal text, it closes the hole
  // and exposes the forbidden physical newline in the literal body.
  const named=(value:string):boolean=>{
    const candidate=value.trim();
    if (/^(?:if|for)\s*\(.*\)\s*\{$/.test(candidate)) return true;
    const match=/^([A-Za-z_][A-Za-z0-9_]*)[ \t]+([^\s])/.exec(candidate);
    return !!match&&!/[+*/%<>=!&|?.#:[\]()-]/.test(match[2]!)&&
      dslStatementKeywordSpellings.some(candidate=>candidate===match[1]);
  };
  if(trimmed==="}"){
    if (followingLine && outerQuote) {
      // Literal text after the hole closes may start with a keyword. An
      // unmatched outer closing quote followed by call syntax belongs to the
      // original label and exposes the physical-newline diagnostic.
      let quotes=0;
      let firstQuote=-1;
      for(let index=0;index<followingLine.length;index+=1){
        if(followingLine[index]==="\\"){index+=1;continue;}
        if(followingLine[index]===outerQuote){if(firstQuote<0)firstQuote=index;quotes+=1;}
      }
      if(quotes%2===1&&firstQuote>=0&&
        /^\s*[,)]/.test(followingLine.slice(firstQuote+1)))return false;
    }
    return followingLine===undefined||!followingLine.trim()||named(followingLine)||/^[{}]$/.test(followingLine.trim());
  }
  if(trimmed==="{"||trimmed==="} else {")return true;
  return named(trimmed);
};
