import { scanCallArgs, scanDslNesting } from "./dslArgScanner";
import { parseDslCallStatement } from "./dslCallParser";
import {
  bareConstructionFor,
  constructionCandidatesFor,
  constructionFor,
  isGeometryDeclarationCategory,
  type DslConstructionCategory,
  type DslConstructionSpec
} from "./dslConstructions";
import { dslStatementKeywords } from "./dslStatementKeywords";

export type DslCallCompletionContext =
  | { kind: "construction"; from: number; to: number; category: DslConstructionCategory }
  | { kind: "argument"; from: number; to: number; spec: DslConstructionSpec; usedArgumentNames: ReadonlySet<string> }
  | { kind: "transformationTarget"; from: number; to: number; operation: string; targetList: boolean }
  | { kind: "transformationAs"; from: number; to: number; operation: string }
  | { kind: "transformationStageName"; from: number; to: number; operation: string }
  | null;

const identifierStart = /[A-Za-z_]/;
const identifierPart = /[A-Za-z0-9_-]/;
const categories = new Set<DslConstructionCategory>([
  "point", "line", "path", "curve", "arc", "text", "image", "if", "for"
]);
const containerCategories = new Set<DslConstructionCategory>(["if", "for"]);
// The modern range call has no positional variable argument: the binder is
// owned by the enclosing for ... in syntax. Both authoring queries borrow
// this one stable projection of the canonical registry definition.
const rangeContainerSpec = (() => {
  const spec=constructionFor("for","");
  return spec&&{...spec,args:spec.args.filter(arg=>!arg.positional)};
})();

const isEscaped = (source: string, index: number) => {
  let count = 0;
  for (let cursor = index - 1; cursor >= 0 && source[cursor] === "\\"; cursor -= 1) count += 1;
  return count % 2 === 1;
};

const topLevelIndex = (source: string, target: string, from = 0) => {
  let quote: string | null = null;
  let depth = 0;
  for (let index = from; index < source.length; index += 1) {
    const character = source[index];
    if (quote) {
      if (character === quote && !isEscaped(source, index)) quote = null;
      continue;
    }
    if ((character === '"' || character === "'") && !isEscaped(source, index)) {
      quote = character;
    } else if (character === "(" || character === "[") {
      depth += 1;
    } else if (character === ")" || character === "]") {
      depth -= 1;
    } else if (character === target && depth === 0) {
      return index;
    }
  }
  return -1;
};

const topLevelOpenParen = (source: string, from = 0) => {
  let quote: string | null = null;
  let depth = 0;
  for (let index = from; index < source.length; index += 1) {
    const character = source[index];
    if (quote) {
      if (character === quote && !isEscaped(source, index)) quote = null;
      continue;
    }
    if ((character === '"' || character === "'") && !isEscaped(source, index)) quote = character;
    else if (character === "(" && depth === 0) return index;
    else if (character === "(" || character === "[") depth += 1;
    else if (character === ")" || character === "]") depth -= 1;
  }
  return -1;
};

const matchingParen = (source: string, open: number) => {
  let quote: string | null = null;
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    const character = source[index];
    if (quote) {
      if (character === quote && !isEscaped(source, index)) quote = null;
      continue;
    }
    if ((character === '"' || character === "'") && !isEscaped(source, index)) {
      quote = character;
    } else if (character === "(") {
      depth += 1;
    } else if (character === ")" && --depth === 0) {
      return index;
    }
  }
  return -1;
};

const nestedDepthAt = (source: string, from: number, pos: number) => {
  let quote: string | null = null;
  let depth = 0;
  for (let index = from; index < pos; index += 1) {
    const character = source[index];
    if (quote) {
      if (character === quote && !isEscaped(source, index)) quote = null;
      continue;
    }
    if ((character === '"' || character === "'") && !isEscaped(source, index)) quote = character;
    else if (character === "(" || character === "[") depth += 1;
    else if (character === ")" || character === "]") depth -= 1;
  }
  return quote ? 1 : depth;
};

const trimStart = (source: string, from: number, to = source.length) => {
  while (from < to && /\s/.test(source[from])) from += 1;
  return from;
};

const leadingIdentifierAt = (source: string): string | null => source.match(/^[A-Za-z_][A-Za-z0-9_]*/)?.[0] ?? null;

const tokenStartAt = (source: string, pos: number, floor: number) => {
  let start = pos;
  while (start > floor && identifierPart.test(source[start - 1])) start -= 1;
  return start;
};

const categoryAt = (source: string): DslConstructionCategory | null => {
  const leading = leadingIdentifierAt(source);
  if (leading && categories.has(leading as DslConstructionCategory)) return leading as DslConstructionCategory;
  if (leading !== dslStatementKeywords.export || !/\s/.test(source[leading.length] ?? "")) return null;
  const categoryStart = trimStart(source, leading.length);
  const exportedCategory = leadingIdentifierAt(source.slice(categoryStart));
  return exportedCategory && isGeometryDeclarationCategory(exportedCategory)
    ? exportedCategory
    : null;
};

const argumentContextAt = (
  source: string,
  pos: number,
  spec: DslConstructionSpec,
  open: number,
  close: number
): DslCallCompletionContext => {
  const content = { start: open + 1, end: close };
  if (pos < content.start || pos > content.end || nestedDepthAt(source, content.start, pos) !== 0) return null;
  const { args } = scanCallArgs(source, content);
  // In `side: , closed: …`, deleting the value leaves the caret inside
  // `side`'s empty raw value span. This must remain a value-edit context,
  // not turn into a fresh argument-key slot just because a comma follows it.
  if (args.some((arg) => {
    const span = arg.valueSpan.start === arg.valueSpan.end && arg.rawValueSpan ? arg.rawValueSpan : arg.valueSpan;
    return arg.value === "" && pos >= span.start && pos <= span.end;
  })) return null;
  const emptyArgumentGap = args.flatMap((arg, index) => {
    if (arg.value !== "" || !arg.rawValueSpan) return [];
    const next = args[index + 1];
    if (!next) return [];
    const nextStart = source.indexOf(`${next.key ?? ""}:`, arg.rawValueSpan.end);
    return nextStart >= 0 ? [{ end: nextStart }] : [];
  });
  if (emptyArgumentGap.some((gap) => pos > 0 && pos <= gap.end)) return null;
  const from = tokenStartAt(source, pos, content.start);
  const prefix = source.slice(from, pos);
  if (prefix && (!identifierStart.test(prefix[0]) || ![...prefix].every((character) => identifierPart.test(character)))) return null;
  const previous = from > content.start ? source[from - 1] : "";
  if (previous && !/\s/.test(previous) && previous !== ",") return null;
  const beforePrefix = source.slice(content.start, from).trimEnd();
  const previousTokenCharacter = beforePrefix.at(-1) ?? "";
  const isArgumentDraft =
    !previousTokenCharacter ||
    previousTokenCharacter === "," ||
    (!"+-*/=:([,".includes(previousTokenCharacter) && !/\s/.test(previousTokenCharacter));
  // An empty value's trimmed valueSpan always collapses toward the far edge
  // of its raw gap (see trimSpan in dslArgScanner.ts), which can land past
  // `pos` once the gap is wider than one separating space - e.g. right after
  // deleting a value that had its own leading+trailing space. Fall back to
  // the untrimmed rawValueSpan (set only for empty values) so the cursor is
  // still recognized as sitting inside that argument's own value, not at a
  // fresh attribute-key slot.
  if (args.some((arg) => {
    const span = arg.valueSpan.start === arg.valueSpan.end && arg.rawValueSpan ? arg.rawValueSpan : arg.valueSpan;
    return pos >= span.start && pos <= span.end;
  }) && !isArgumentDraft) return null;
  if (spec.args.some((arg) => arg.positional) && !args.some((arg) => arg.key === null)) return null;
  // `for (i ` is still the positional-variable entry flow. The argument
  // scanner cannot split `i fr` until `fr:` is complete, so only surface a
  // named-key menu once the user starts that next token; an empty separator
  // must not make the menu race the positional input.
  if (spec.category === "for" && !/^for\s+[^\s]+\s+in\s+range\s*\(/.test(source) && !args.some((arg) => arg.key !== null) && !prefix) return null;
  return {
    kind: "argument",
    from,
    to: pos,
    spec,
    usedArgumentNames: new Set(args.flatMap((arg) => arg.key ? [arg.key] : []))
  };
};

const constructionContextAt = (
  source: string,
  pos: number,
  category: DslConstructionCategory,
  equals: number
): DslCallCompletionContext => {
  const from = trimStart(source, equals + 1);
  if (pos < from) return null;
  const prefix = source.slice(from, pos);
  if (prefix && (!identifierStart.test(prefix[0]) || ![...prefix].every((character) => identifierPart.test(character)))) return null;
  const candidates = constructionCandidatesFor(category).filter((spec) => spec.construction.startsWith(prefix));
  return candidates.length > 0 ? { kind: "construction", from, to: pos, category } : null;
};

/**
 * Tolerantly identifies only a call's construction slot || its depth-one
 * argument-key slot. This intentionally runs before a complete parse exists,
 * so partial vertical statements keep completing without a parallel grammar.
 */
const transformationHeaderContextAt = (
  source: string,
  pos: number,
  operation: string,
  open: number
): DslCallCompletionContext => {
  const keywordEnd = operation.length;
  let headerEnd = open >= 0 ? open : source.length;
  if (pos < keywordEnd || pos > headerEnd) return null;
  const headerStart = trimStart(source, keywordEnd, headerEnd);
  const header = source.slice(headerStart, headerEnd);
  const asMatch = /(?:^|\s)as(?:\s|$)/.exec(header);
  if (asMatch) {
    const asStart = headerStart + asMatch.index + (asMatch[0].startsWith(" ") ? 1 : 0);
    const stageStart = trimStart(source, asStart + 2, headerEnd);
    if (pos >= stageStart) {
      const from = tokenStartAt(source, pos, stageStart);
      return { kind: "transformationStageName", from, to: pos, operation };
    }
    if (pos >= asStart && pos <= asStart + 2) {
      return { kind: "transformationAs", from: asStart, to: pos, operation };
    }
    headerEnd = asStart;
  }

  const trimmedEnd = (() => {
    let end = headerEnd;
    while (end > headerStart && /\s/.test(source[end - 1]!)) end -= 1;
    return end;
  })();
  const list = source[headerStart] === "[";
  if (pos > trimmedEnd && trimmedEnd > headerStart && !list) {
    return { kind: "transformationAs", from: trimmedEnd, to: pos, operation };
  }
  const contentStart = list ? headerStart + 1 : headerStart;
  const contentEnd = list ? Math.max(contentStart, source[trimmedEnd - 1] === "]" ? trimmedEnd - 1 : headerEnd) : trimmedEnd;
  if (pos < contentStart || pos > contentEnd) return null;
  const commas = scanDslNesting(source, { start: contentStart, end: contentEnd }).topLevelCommas;
  const floor = (commas.filter((comma) => comma < pos).at(-1) ?? contentStart - 1) + 1;
  const memberStart = trimStart(source, floor, pos);
  if (source[memberStart] === "@") return null;
  return { kind: "transformationTarget", from: memberStart, to: pos, operation, targetList: list };
};

export const dslCallCompletionContextAt = (source: string, pos: number): DslCallCompletionContext => {
  const transformationSpec = constructionFor("transformation", leadingIdentifierAt(source) ?? "");
  if (transformationSpec) {
    const parsed = parseDslCallStatement(source).statement;
    const parsedOpen = parsed?.transformationCallSpan ? parsed.transformationCallSpan.start - 1 : -1;
    const open = source[parsedOpen] === "(" ? parsedOpen : -1;
    const headerContext = transformationHeaderContextAt(source, pos, transformationSpec.construction, open);
    if (headerContext) return headerContext;
    if (open < 0) return null;
    const close = matchingParen(source, open);
    return argumentContextAt(source, pos, transformationSpec, open, close >= 0 ? close : source.length);
  }

  const bareSpec = bareConstructionFor(leadingIdentifierAt(source) ?? "");
  if (bareSpec) {
    const open = topLevelOpenParen(source);
    if (open < 0) return null;
    const close = matchingParen(source, open);
    return argumentContextAt(source, pos, bareSpec, open, close >= 0 ? close : source.length);
  }

  const category = categoryAt(source);
  if (!category) return null;

  if (containerCategories.has(category)) {
    const open = topLevelOpenParen(source);
    if (open < 0) return null;
    const close = matchingParen(source, open);
    const baseSpec = constructionFor(category, "");
    const spec = category === "for" && /^for\s+[^\s]+\s+in\s+range\s*\(/.test(source)
      ? rangeContainerSpec
      : baseSpec;
    return spec ? argumentContextAt(source, pos, spec, open, close >= 0 ? close : source.length) : null;
  }

  const equals = topLevelIndex(source, "=");
  if (equals < 0) return null;
  const open = topLevelOpenParen(source, equals + 1);
  if (open < 0 || pos <= open) return constructionContextAt(source, pos, category, equals);
  const construction = source.slice(trimStart(source, equals + 1), open).trim();
  const spec = constructionFor(category, construction);
  if (!spec) return null;
  const close = matchingParen(source, open);
  return argumentContextAt(source, pos, spec, open, close >= 0 ? close : source.length);
};
