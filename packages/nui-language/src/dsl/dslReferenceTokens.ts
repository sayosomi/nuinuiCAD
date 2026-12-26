import { isDslSymbolicOperatorChar, unquoteDslString } from "./dslLexicalPrimitives";

/** Completion's incomplete qualified token; use the whole receiver path,
 * not a suffix after its penultimate separator. The final member may be
 * empty while typing. Validate the receiver with the actual reference reader. */
export const qualifiedDslCompletionPrefix=(source:string,from:number,to:number)=>{
  const match=source.slice(from,to).match(/(?:::)?(?:[^\s"'#=()[\]{},;:.]+::)+[^\s"'#=()[\]{},;:.]*$/u);
  if(!match)return null;
  const start=from+(match.index??0);
  if(match[0].startsWith("@")||source[start-1]==="@")return null;
  const separator=match[0].lastIndexOf("::");
  const qualifier=match[0].slice(0,separator);
  const parsed=readDslReferencePath(qualifier);
  if(parsed.kind!=="valid"||parsed.end!==qualifier.length)return null;
  return {qualifier,from:start+separator+2,to};
};

/** An editor-only unassigned reference marker, never a formal value. */
export const UNASSIGNED_GEOMETRY_REFERENCE_TOKEN = "<?>";

export type DslReferencePath = {
  absolute: boolean;
  /** Explicit lexical Module-body root. Its first segment is syntax, not a declaration. */
  moduleBody?: true;
  segments: string[];
};

/** A single ordinary Source path, without a namespace, index or member. */
export const isSingleAuthoredReferenceName = (source: string): boolean => {
  const parsed = parseDslSourceReferenceAt(source, 0, source.length, { rolePostfix: true });
  return parsed.kind === "valid" && parsed.reference.pathRange.end === source.length &&
    !parsed.reference.path.absolute && !parsed.reference.path.moduleBody && parsed.reference.path.segments.length === 1;
};

export type DslReferenceRange = {
  start: number;
  end: number;
};

/** Syntactic postfix roles only. Scope and receiver type determine if
 * a role is legal; this reader does not guess a member from its spelling. */
export type DslReferencePostfix =
  | { kind: "member" | "geometry"; optional: boolean; name: string; markerRange: DslReferenceRange; nameRange: DslReferenceRange }
  | { kind: "index"; expression: string; range: DslReferenceRange; expressionRange: DslReferenceRange };

export type DslSourceReference = {
  /** The source token without surrounding whitespace. */
  source: string;
  /** The source path text and path span are unsigiled. */
  path: DslReferencePath;
  pathText: string;
  /** Raw scalar expression inside the optional occurrence brackets. */
  occurrenceIndex: string | null;
  occurrenceIndexRange: DslReferenceRange | null;
  /** The complete `[index]` span, including both brackets. */
  occurrenceRange: DslReferenceRange | null;
  property: string | null;
  fullRange: DslReferenceRange;
  pathRange: DslReferenceRange;
  propertyRange: DslReferenceRange | null;
  /** Source-ordered postfix nodes from the role-aware reader. */
  postfix?: readonly DslReferencePostfix[];
};

export type DslSourceReferenceParseError = {
  kind: "invalid";
  code: "missing-sigil" | "missing-path" | "malformed-path" | "missing-index" | "unterminated-index" | "missing-property" | "trailing-junk";
  range: DslReferenceRange;
  message: string;
};

export type DslSourceReferenceParseResult =
  | { kind: "valid"; reference: DslSourceReference }
  | DslSourceReferenceParseError;

export type DslReferencePathReadResult =
  | { kind: "valid"; path: DslReferencePath; name: string; end: number }
  | { kind: "invalid"; end: number; invalidAt: number };

export type DslReferencePathSegment = {
  name: string;
  start: number;
  end: number;
};

export type DslReferencePathSegmentsReadResult =
  | { kind: "valid"; absolute: boolean; segments: readonly DslReferencePathSegment[]; end: number }
  | { kind: "invalid"; end: number; invalidAt: number };

const isEscaped = (source: string, index: number) => {
  let backslashes = 0;
  for (let cursor = index - 1; cursor >= 0 && source[cursor] === "\\"; cursor -= 1) backslashes += 1;
  return backslashes % 2 === 1;
};

const isPathSegmentChar = (value: string) =>
  value.length > 0 && !/\s/.test(value) && !"'\"#=()[]{},;:.?".includes(value);

/**
 * Reads a path without deciding whether it is a source reference. The path
 * reader is shared by the path-only namespace API, source references, && the
 * typed scalar adapter. It stops before an unquoted `.` so the caller can
 * parse property access without maintaining another `::` grammar.
 */
const readReferencePath = (
  source: string,
  start: number,
  end: number,
  isSegmentChar: (value: string) => boolean
): DslReferencePathReadResult => {
  const absolute = start+2<=end&&source.slice(start,start+2)==="::";
  const moduleBody = !absolute && source.slice(start, Math.min(end, start + "module::".length)) === "module::";
  let cursor = absolute ? start + 2 : start;
  const segments: string[] = [];
  const pathStart = start;

  if (absolute && cursor >= end) return { kind: "invalid", end: cursor, invalidAt: start };
  for (;;) {
    const segmentStart = cursor;
    if (cursor >= end || source[cursor] === ".") {
      return { kind: "invalid", end: cursor, invalidAt: Math.max(pathStart, cursor - 2) };
    }

    let segmentEnd: number;
    if (source[cursor] === '"' || source[cursor] === "'") {
      const quote = source[cursor];
      cursor += 1;
      let closed = false;
      while (cursor < end) {
        if (source[cursor] === quote && !isEscaped(source, cursor)) {
          cursor += 1;
          closed = true;
          break;
        }
        cursor += 1;
      }
      if (!closed) return { kind: "invalid", end: cursor, invalidAt: segmentStart };
      segmentEnd = cursor;
    } else {
      while (cursor < end && isSegmentChar(source[cursor])) cursor += 1;
      segmentEnd = cursor;
      if (segmentEnd === segmentStart) return { kind: "invalid", end: cursor, invalidAt: cursor };
    }

    segments.push(unquoteDslString(source.slice(segmentStart, segmentEnd)));
    // Respect the caller-owned token range. A Group wildcard or a different
    // syntactic carrier may start with :: immediately after this path.
    if (cursor+2>end||source.slice(cursor,cursor+2)!=="::") break;
    const separatorStart = cursor;
    cursor += 2;
    if (
      cursor >= end ||
      source[cursor] === "." ||
      (source[cursor] !== '"' && source[cursor] !== "'" && !isSegmentChar(source[cursor]))
    ) {
      return { kind: "invalid", end: cursor, invalidAt: separatorStart };
    }
  }

  return {
    kind: "valid",
    path: { absolute, ...(moduleBody ? { moduleBody: true as const } : {}), segments },
    name: source.slice(pathStart, cursor),
    end: cursor
  };
};

export const readDslReferencePath = (source: string, start = 0, end = source.length): DslReferencePathReadResult =>
  readReferencePath(source, start, end, isPathSegmentChar);

const isSourcePathSegmentChar = (value: string) =>
  isPathSegmentChar(value) && !isDslSymbolicOperatorChar(value);

/**
 * Projects the already-parsed qualified path into its source segments. This
 * deliberately shares the path reader's character and quote rules; callers
 * use the returned ranges only after semantic resolution has identified the
 * declaration represented by each segment.
 */
export const readDslReferencePathSegments = (
  source: string,
  start = 0,
  end = source.length
): DslReferencePathSegmentsReadResult => {
  const parsed = readDslReferencePath(source, start, end);
  if (parsed.kind === "invalid") return parsed;

  const absolute = source.slice(start, start + 2) === "::";
  let cursor = absolute ? start + 2 : start;
  const segments: DslReferencePathSegment[] = [];
  for (const name of parsed.path.segments) {
    const segmentStart = cursor;
    if (source[cursor] === "\"" || source[cursor] === "'") {
      const quote = source[cursor];
      cursor += 1;
      while (cursor < parsed.end) {
        if (source[cursor] === quote && !isEscaped(source, cursor)) {
          cursor += 1;
          break;
        }
        cursor += 1;
      }
    } else {
      while (cursor < parsed.end && isPathSegmentChar(source[cursor])) cursor += 1;
    }
    segments.push({ name, start: segmentStart, end: cursor });
    if (cursor+2<=parsed.end&&source.slice(cursor,cursor+2)==="::")cursor+=2;
  }
  return { kind: "valid", absolute, segments, end: parsed.end };
};

// `::` is structural only outside quoted segments. Keeping this split in one
// helper prevents serializers from quoting a qualified reference as one name.
export const parseDslReferenceToken = (token: string): DslReferencePath => {
  const value = token.trim();
  const result = readDslReferencePath(value);
  if (result.kind === "valid" && result.end === value.length) return result.path;
  // Keep the path-only API total for dangling/internal model IDs. Strict
  // source parsing is provided by parseDslSourceReference && is the only
  // parser used at source-reference boundaries.
  return { absolute: value.startsWith("::"), segments: [unquoteDslString(value.replace(/^::/, ""))] };
};

/** Boundary characters shared by strict source-reference properties and the
 * scalar tokenizer's postfix-property form. */
export const isDslReferencePropertyBoundary = (value: string) =>
  isDslSymbolicOperatorChar(value) || /\s/.test(value) || "()+*/<>!=&|,[]{};:'\"?@".includes(value);

const readProperty = (source: string, start: number, end: number) => {
  let cursor = start;
  let segmentStart = start;
  while (cursor < end) {
    const char = source[cursor];
    if (char === "[") {
      const index = source.slice(cursor, end).match(/^\[\d+\]/)?.[0];
      if (!index) break;
      cursor += index.length;
      continue;
    }
    if (char === ".") {
      if (cursor === segmentStart) return { end: cursor, invalidAt: cursor, value: "" };
      cursor += 1;
      segmentStart = cursor;
      continue;
    }
    if (isDslReferencePropertyBoundary(char)) break;
    cursor += 1;
  }
  if (cursor === segmentStart) return { end: cursor, invalidAt: start, value: "" };
  return { end: cursor, invalidAt: -1, value: source.slice(start, cursor) };
};

const readOccurrenceIndex = (source: string, start: number, end: number) => {
  let cursor = start + 1;
  let depth = 1;
  let quote: string | null = null;
  while (cursor < end) {
    const character = source[cursor]!;
    if (quote) {
      if (character === quote && !isEscaped(source, cursor)) quote = null;
      cursor += 1;
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      cursor += 1;
      continue;
    }
    if (character === "[") depth += 1;
    if (character === "]") {
      depth -= 1;
      if (depth === 0) {
        const indexStart = start + 1;
        const indexEnd = cursor;
        let trimmedIndexStart = indexStart;
        let trimmedIndexEnd = indexEnd;
        while (trimmedIndexStart < trimmedIndexEnd && /\s/.test(source[trimmedIndexStart]!)) trimmedIndexStart += 1;
        while (trimmedIndexEnd > trimmedIndexStart && /\s/.test(source[trimmedIndexEnd - 1]!)) trimmedIndexEnd -= 1;
        return {
          end: cursor + 1,
          indexStart: trimmedIndexStart,
          indexEnd: trimmedIndexEnd,
          value: source.slice(indexStart, indexEnd).trim()
        };
      }
    }
    cursor += 1;
  }
  return null;
};

const sourceReferenceError = (
  code: DslSourceReferenceParseError["code"],
  range: DslReferenceRange,
  message: string
): DslSourceReferenceParseError => ({ kind: "invalid", code, range, message });

/** Reads role postfixes; only optional markers may follow whitespace. Expression parsers may own index interiors. */
export const readDslReferenceRolePostfix = (
  source: string,
  start: number,
  end: number,
  options: { parseOccurrenceIndex?: boolean; allowIncompleteProperty?: boolean }
): { kind: "valid"; postfix: DslReferencePostfix[]; end: number } |
   { kind: "invalid"; error: DslSourceReferenceParseError; end: number } => {
  const postfix: DslReferencePostfix[] = [];
  let cursor = start;
  while (cursor < end) {
    if (/\s/.test(source[cursor]!)) {
      let next = cursor + 1;
      while (next < end && /\s/.test(source[next]!)) next += 1;
      if (next + 1 >= end || source[next] !== "?" || (source[next + 1] !== "." && source[next + 1] !== "#")) break;
      cursor = next;
    }
    const first = source[cursor];
    if (first === "[") {
      if (options.parseOccurrenceIndex === false) break;
      const parsed = readOccurrenceIndex(source, cursor, end);
      if (!parsed) {
        return { kind: "invalid", end, error: sourceReferenceError(
          "unterminated-index", { start: cursor, end }, "occurrence index を閉じる「]」がありません。") };
      }
      const range = { start: cursor, end: parsed.end };
      if (!parsed.value) {
        return { kind: "invalid", end: parsed.end, error: sourceReferenceError(
          "missing-index", range, "occurrence index の式が必要です。") };
      }
      postfix.push({ kind: "index", expression: parsed.value, range,
        expressionRange: { start: parsed.indexStart, end: parsed.indexEnd } });
      cursor = parsed.end;
      continue;
    }

    const guarded = first === "?" && cursor + 1 < end;
    const marker = guarded ? source[cursor + 1] : first;
    if (marker !== "." && marker !== "#") break;
    // '..' belongs to the interval expression, not to the receiver.
    if (!guarded && marker === "." && cursor + 1 < end && source[cursor + 1] === ".") break;
    const markerRange = { start: cursor, end: cursor + (guarded ? 2 : 1) };
    const nameStart = markerRange.end;
    cursor = nameStart;
    while (cursor < end && source[cursor] !== "@" && isSourcePathSegmentChar(source[cursor]!)) cursor += 1;
    if (cursor === nameStart && !(options.allowIncompleteProperty && cursor === end)) {
      return { kind: "invalid", end: cursor, error: sourceReferenceError(
        "missing-property", markerRange, `「${source.slice(markerRange.start, markerRange.end)}」の後に参照名が必要です。`) };
    }
    postfix.push({ kind: marker === "." ? "member" : "geometry", optional: guarded,
      name: source.slice(nameStart, cursor), markerRange, nameRange: { start: nameStart, end: cursor } });
  }
  return { kind: "valid", postfix, end: cursor };
};

/** Parses one complete `qualifiedName[.property]` source token. */
const parseCompleteSourceReference = (source: string, rolePostfix = false): DslSourceReferenceParseResult => {
  let start = 0;
  while (start < source.length && /\s/.test(source[start])) start += 1;
  let end = source.length;
  while (end > start && /\s/.test(source[end - 1])) end -= 1;
  if (start === end) return sourceReferenceError("missing-path", { start, end }, "参照先のqualified nameが必要です。");
  if (source[start] === "@") {
    return sourceReferenceError("missing-sigil", { start, end: Math.min(start + 1, end) }, "通常参照に「@」は使えません。");
  }
  const parsed = parseDslSourceReferenceAt(source, start, end, { rolePostfix });
  if (parsed.kind === "valid" && parsed.end === end) {
    return { kind: "valid", reference: parsed.reference };
  }
  if (parsed.kind === "invalid") return parsed.error;
  return sourceReferenceError("trailing-junk", { start: parsed.end, end }, "参照の末尾に余分な文字があります。");
};

export const parseDslSourceReference = (source: string): DslSourceReferenceParseResult => parseCompleteSourceReference(source);

/** Project a path's authored endpoint selector to the existing point-operand
 * carrier, keeping the lexical path and physical selector ranges separate. */
const authoredEndpointReference = (
  reference: DslSourceReference, allowMemberReceiver: boolean, allowCenter = false
): DslSourceReference | null => {
  const postfix = reference.postfix;
  const endpoint = postfix?.at(-1);
  const indexed = postfix?.length === 2 && postfix[0]?.kind === "index";
  const member = allowMemberReceiver && postfix?.length === 2 && postfix[0]?.kind === "member" && !postfix[0].optional;
  if ((postfix?.length !== 1 && !indexed && !member) || endpoint?.kind !== "geometry" || endpoint.optional ||
      (endpoint.name !== "start" && endpoint.name !== "end" && !(allowCenter && !indexed && endpoint.name === "center"))) return null;
  return { ...reference, property: endpoint.name, propertyRange: endpoint.nameRange };
};

export const parseDslAuthoredEndpointReference = (source: string, allowMemberReceiver = false): DslSourceReference | null => {
  const parsed = parseCompleteSourceReference(source, true);
  return parsed.kind === "valid" ? authoredEndpointReference(parsed.reference, allowMemberReceiver) : null;
};

/** Preserve an explicit member receiver independently of endpoint projection.
 * Geometry and nominal record authority are decided by the consumer. */
export const parseDslAuthoredGeometryOperandReference = (source: string): DslSourceReference | null => {
  const parsed = parseCompleteSourceReference(source, true);
  if (parsed.kind !== "valid") return null;
  const postfix = parsed.reference.postfix;
  const member = postfix?.[0];
  if (member?.kind === "member" && !member.optional) {
    const index = postfix?.[1];
    if (index?.kind === "index") {
      const reference = { ...parsed.reference, occurrenceIndex: index.expression, occurrenceIndexRange: index.expressionRange,
        occurrenceRange: index.range };
      if (postfix?.length === 2) return reference;
      const endpoint = postfix?.[2];
      if (postfix?.length === 3 && endpoint?.kind === "geometry" && !endpoint.optional &&
          (endpoint.name === "start" || endpoint.name === "end")) {
        return { ...reference, property: endpoint.name, propertyRange: endpoint.nameRange };
      }
      return null;
    }
    if (postfix?.length === 1) return parsed.reference;
  }
  return authoredEndpointReference(parsed.reference, true, true);
};

/** Parse a direct collection receiver and one authored index for read-only
 * typed geometry operands. The caller proves collection kind, index and bounds;
 * this projection must not turn an occurrence or a generated member into one. */
export const parseDslAuthoredIndexedGeometryOperandReference = (source: string): DslSourceReference | null => {
  const parsed = parseCompleteSourceReference(source, true);
  if (parsed.kind !== "valid" || parsed.reference.postfix?.[0]?.kind !== "index") return null;
  return parsed.reference.postfix.length === 1 ? parsed.reference : authoredEndpointReference(parsed.reference, false);
};

/** Project only a lexical drawable's construction-input member onto the existing carrier.
 * Member and optional receivers do not expose private construction inputs. */
export const parseDslAuthoredConstructionInputReference = (source: string): DslSourceReference | null => {
  const parsed = parseCompleteSourceReference(source, true);
  if (parsed.kind !== "valid") return null;
  const reference = parsed.reference;
  const selectors = reference.postfix ?? [];
  const parts = selectors[0]?.kind === "index" ? selectors.slice(1) : selectors;
  const input = parts[0];
  const argument = parts[1];
  if (input?.kind !== "geometry" || input.optional || input.name !== "input" || parts.length > 2 ||
      (argument && (argument.kind !== "geometry" || argument.optional))) return null;
  return { ...reference, property: argument ? `input.${argument.name}` : "input",
    propertyRange: { start: input.nameRange.start, end: argument?.nameRange.end ?? input.nameRange.end } };
};

/** A writable selector can name a member or its start/end, never a read-only geometry property. */
export const parseDslAuthoredTransformationTarget = (source: string): DslSourceReference | null => {
  const reference = parseDslAuthoredGeometryOperandReference(source);
  return reference?.property === "center" ||
    (reference?.occurrenceRange && reference.postfix?.[0]?.kind === "member") ? null : reference;
};

/** Reads a source reference at an absolute source position, stopping at the
 * next expression/argument boundary. Returned ranges are absolute. */
export const parseDslSourceReferenceAt = (
  source: string,
  start: number,
  end = source.length,
  options: { parseOccurrenceIndex?: boolean; allowIncompleteProperty?: boolean; allowOptionalProperty?: boolean; rolePostfix?: boolean } = {}
): { kind: "valid"; reference: DslSourceReference; end: number } | { kind: "invalid"; error: DslSourceReferenceParseError; end: number } => {
  if (source[start] === "@") {
    return { kind: "invalid", end: start + 1, error: sourceReferenceError("missing-sigil", { start, end: start + 1 }, "通常参照に「@」は使えません。") };
  }
  const pathStart = start;
  const path = readReferencePath(source, pathStart, end, isSourcePathSegmentChar);
  if (path.kind === "invalid") {
    const missing = path.invalidAt === start && source[start] !== '"' && source[start] !== "'";
    return {
      kind: "invalid",
      end: Math.max(path.end, start + 1),
      error: sourceReferenceError(
        missing ? "missing-path" : "malformed-path",
        missing
          ? { start, end: Math.min(start + 1, end) }
          : { start: path.invalidAt, end: Math.min(path.invalidAt + 1, end) },
        missing ? "qualified nameが必要です。" : "qualified nameのpathが不正です。"
      )
    };
  }
  const pathSegments = readDslReferencePathSegments(source, pathStart, path.end);
  if (pathSegments.kind === "valid") {
    const quotedSegment = pathSegments.segments.find((segment) => {
      const first = source[segment.start];
      return first === '"' || first === "'";
    });
    if (quotedSegment) {
      return {
        kind: "invalid",
        end: quotedSegment.end,
        error: sourceReferenceError(
          "malformed-path",
          { start: quotedSegment.start, end: quotedSegment.end },
          "参照名を引用符で囲むことはできません。"
        )
      };
    }
    const markedSegment = pathSegments.segments.find((segment) => source.slice(segment.start, segment.end).includes("@"));
    if (markedSegment) {
      const marker = source.indexOf("@", markedSegment.start);
      return {
        kind: "invalid",
        end: marker + 1,
        error: sourceReferenceError(
          "malformed-path",
          { start: marker, end: marker + 1 },
          "「@」はchoice optionの前置記号であり、参照名には含められません。"
        )
      };
    }
  }
  // Migration slice: consumers explicitly request role-preserving syntax
  // until all source producers and semantic consumers switch together.
  if (options.rolePostfix) {
    const suffix = readDslReferenceRolePostfix(source, path.end, end, options);
    if (suffix.kind === "invalid") return suffix;
    const first = suffix.postfix[0];
    const index = first?.kind === "index" ? first : null;
    return { kind: "valid", end: suffix.end, reference: {
      source: source.slice(start, suffix.end), path: path.path, pathText: source.slice(pathStart, path.end),
      occurrenceIndex: index?.expression ?? null, occurrenceIndexRange: index?.expressionRange ?? null,
      occurrenceRange: index?.range ?? null, property: null, propertyRange: null,
      pathRange: { start: pathStart, end: path.end }, fullRange: { start, end: suffix.end }, postfix: suffix.postfix
    } };
  }
  let cursor = path.end;
  let occurrenceIndex: string | null = null;
  let occurrenceIndexRange: DslReferenceRange | null = null;
  let occurrenceRange: DslReferenceRange | null = null;
  if (options.parseOccurrenceIndex !== false && source[cursor] === "[") {
    const occurrence = readOccurrenceIndex(source, cursor, end);
    if (!occurrence) {
      return {
        kind: "invalid",
        end,
        error: sourceReferenceError("unterminated-index", { start: cursor, end }, "occurrence index を閉じる「]」がありません。")
      };
    }
    if (!occurrence.value) {
      return {
        kind: "invalid",
        end: occurrence.end,
        error: sourceReferenceError("missing-index", { start: cursor, end: occurrence.end }, "occurrence index の式が必要です。")
      };
    }
    occurrenceIndex = occurrence.value;
    occurrenceIndexRange = { start: occurrence.indexStart, end: occurrence.indexEnd };
    occurrenceRange = { start: cursor, end: occurrence.end };
    cursor = occurrence.end;
  }
  let property: string | null = null;
  let propertyRange: DslReferenceRange | null = null;
  const optionalProperty = options.allowOptionalProperty && source.slice(cursor, cursor + 2) === "?.";
  if (source[cursor] === "." || optionalProperty) {
    const propertyStart = cursor + (optionalProperty ? 2 : 1);
    const parsedProperty = readProperty(source, propertyStart, end);
    if (!parsedProperty.value) {
      const incomplete = options.allowIncompleteProperty && (
        propertyStart === end ||
        (source[end - 1] === "." && source[end - 2] !== ".")
      );
      if (incomplete) {
        property = source.slice(propertyStart, end);
        propertyRange = { start: propertyStart, end };
        cursor = end;
      } else {
        return {
          kind: "invalid",
          end: Math.max(propertyStart, cursor + 1),
          error: sourceReferenceError("missing-property", { start: cursor, end: Math.min(cursor + 1, end) }, "「.」の後にプロパティ名が必要です。")
        };
      }
    } else {
      property = parsedProperty.value;
      propertyRange = { start: propertyStart, end: parsedProperty.end };
      cursor = parsedProperty.end;
    }
  }
  const reference: DslSourceReference = {
    source: source.slice(start, cursor),
    path: path.path,
    pathText: source.slice(pathStart, path.end),
    occurrenceIndex,
    occurrenceIndexRange,
    occurrenceRange,
    property,
    fullRange: { start, end: cursor },
    pathRange: { start: pathStart, end: path.end },
    propertyRange
  };
  return { kind: "valid", reference, end: cursor };
};

export const formatDslReferencePath = ({ absolute, segments }: DslReferencePath): string => {
  if (segments.length === 0 || segments.some((segment) => !segment || segment.includes("@") || [...segment].some((char) => !isPathSegmentChar(char)))) {
    throw new TypeError("source reference path contains an invalid unquoted identifier");
  }
  return `${absolute ? "::" : ""}${segments.join("::")}`;
};

/** Only existing model-ID positions may serialize a bare operator-bearing ID. */
export const formatDslModelIdToken = (id: string): string => {
  const path = readDslReferencePath(id);
  if (!/[@'"\s]/.test(id) && path.kind === "valid" && path.end === id.length &&
      !path.path.absolute && path.path.segments.length === 1) return id;
  return formatDslReferenceToken(id);
};

export const formatDslReferenceToken = (token: string): string => {
  const parsed = parseDslSourceReference(token);
  if (parsed.kind !== "valid") throw new TypeError("source reference must use an unquoted path");
  return formatDslSourceReference(parsed.reference);
};

/** Canonical formatting only needs the selector's semantic spelling, not an
 * invented source span for a selector projected from a declaration name. */
export type DslReferenceSpellingPostfix =
  | Pick<Extract<DslReferencePostfix, { kind: "index" }>, "kind" | "expression">
  | Pick<Extract<DslReferencePostfix, { kind: "member" | "geometry" }>, "kind" | "optional" | "name">;

/** Formats a canonical, unsigiled source reference. Invalid source identifiers
 * fail closed instead of being made valid by quoting them. */
export const formatDslSourceReference = (reference: Pick<DslSourceReference, "path" | "property"> & Partial<Pick<DslSourceReference, "occurrenceIndex">> &
  { postfix?: readonly DslReferenceSpellingPostfix[] }) => {
  if (reference.postfix) {
    const suffix = reference.postfix.map(part => {
      if (part.kind === "index") {
        const token = `[${part.expression}]`;
        const index = readOccurrenceIndex(token, 0, token.length);
        if (!index?.value || index.end !== token.length) throw new TypeError("source reference index is invalid");
        return token;
      }
      if (!part.name || part.name.includes("@") || [...part.name].some(char => !isSourcePathSegmentChar(char))) {
        throw new TypeError("source reference member contains an invalid unquoted identifier");
      }
      return `${part.optional ? "?" : ""}${part.kind === "member" ? "." : "#"}${part.name}`;
    }).join("");
    return formatDslReferencePath(reference.path) + suffix;
  }
  const property = reference.property ?? "";
  if (property && property.split(".").some((segment) => !segment || segment.includes("@") || [...segment].some((char) => !isPathSegmentChar(char)))) {
    throw new TypeError("source reference property contains an invalid unquoted identifier");
  }
  return `${formatDslReferencePath(reference.path)}${reference.occurrenceIndex !== null && reference.occurrenceIndex !== undefined ? `[${reference.occurrenceIndex}]` : ""}${property ? `.${property}` : ""}`;
};
