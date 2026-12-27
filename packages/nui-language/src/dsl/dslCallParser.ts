import { unknownConstructionDiagnostic, unknownConstructionArgumentDiagnostic } from "./dslUnknownNameDiagnostic";
import { rootStageReferenceLayoutFor } from "./dslRootStageReferenceLayout";
import { getBuiltinConstantDefinition } from "../scalars/builtinConstants";
import { IDENTIFIER_PATTERN } from "../scalars/literalScanner";
import { parseBezierKnots } from "./dslBezierKnots";
import type { CadElementType } from "../types/geometry";
import {
  bareConstructionFor,
  categoriesForConstruction,
  commonArgSpecs,
  constructionCandidatesFor,
  constructionFor,
  MUTATION_CATEGORY,
  isGeometryDeclarationCategory,
  type DslArgSpec,
} from "./dslConstructions";
import { matchingDslDelimiter, scanCallArgs, type ScannedArg } from "./dslArgScanner";
import type { DslAttribute, DslDiagnosticPresentation, DslForCarryClause, DslSpan } from "./dslTypes";
import { parseDslDeclaredValueType } from "./dslTypeParser";
import { isAuthoredDslName, isBareDslName, unquoteDslString } from "./dslTokens";
import { parseDslAuthoredTransformationTarget, parseDslSourceReference } from "./dslReferenceTokens";

export type DslCallDiagnostic = { message: string; span: DslSpan; code?: string; presentation?: DslDiagnosticPresentation };

export type DslCallStatement = {
  category: string;
  construction: string;
  elementType: CadElementType | null;
  name: string;
  nameSpan: DslSpan | null;
  keywordSpan: DslSpan;
  constructionSpan: DslSpan | null;
  args: ScannedArg[];
  attrs: DslAttribute[];
  payloadSpans: Record<string, DslSpan>;
  modifierNames: string[];
  modifierNameSpans: DslSpan[];
  /** Source-layer name selected by an optional drawable `in layer` clause. */
  layerReference?: string;
  /** Exact logical span of the layer reference token, excluding `in`. */
  layerReferenceSpan?: DslSpan;
  opensBlock: boolean;
  /** Header-owned target selectors for a declarative transformation clause. */
  transformationTargets?: DslTransformationTargetSyntax[];
  /** Complete header slot, retained even while its selector/list is unfinished. */
  transformationTargetSpan?: DslSpan;
  transformationCallSpan?: DslSpan;
  /** Optional immutable checkpoint declared by `as`. */
  stageName?: string | null;
  stageNameSpan?: DslSpan | null;
  /** Collection source for a statement-for header. Range headers keep the
   * existing min/max/step argument representation and leave this absent. */
  forSource?: string;
  forSourceSpan?: DslSpan;
  forCarries?: readonly DslForCarryClause[];
};

export type DslTransformationTargetSyntax = {
  source: string;
  span: DslSpan;
};

export type DslCallParseResult = {
  statement: DslCallStatement | null;
  diagnostics: DslCallDiagnostic[];
};

/**
 * The declaration parser deliberately keeps initializers opaque.  This is the
 * shared, call-parser-owned representation used when a later semantic owner
 * needs to inspect a construction initializer without inventing another call
 * grammar or argument validator.
 */
export type DslConstructionInvocation = {
  construction: string;
  constructionSpan: DslSpan;
  callSpan: DslSpan;
  args: ScannedArg[];
  payloadSpans: Record<string, DslSpan>;
  categories: readonly string[];
  category: string | null;
  elementType: CadElementType | null;
  pureValueInterface?: "point" | "line" | "path";
};

export type DslConstructionInvocationParseResult = {
  invocation: DslConstructionInvocation | null;
  diagnostics: DslCallDiagnostic[];
};

export type ParseDslConstructionInvocationOptions = {
  spanOffset?: number;
  /** Semantic callers may select the applicable registry overload before
   * validation. Generic parser callers retain the registry's first candidate. */
  spec?: import("./dslConstructions").DslConstructionSpec;
  /** A value form can reuse declared arguments without drawable metadata. */
  allowCommonArguments?: boolean;
};

export type ParseDslCallOptions = { opensBlock?: boolean; requireStyleName?: boolean; stagedAuthoredEndpoint?: true };

export const CONSTRUCTION_CATEGORY_MISMATCH_CODE = "construction-category-mismatch";

const identifier = /^[A-Za-z_][A-Za-z0-9_]*/;
const containerCategories = new Set(["group", "if", "for"]);
const whitespace = /\s/;

const trimSpan = (source: string, start: number, end: number): DslSpan => {
  while (start < end && whitespace.test(source[start])) start += 1;
  while (end > start && whitespace.test(source[end - 1])) end -= 1;
  return { start, end };
};

const escaped = (source: string, index: number) => {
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
      if (character === quote && !escaped(source, index)) quote = null;
      continue;
    }
    if ((character === "\"" || character === "'") && !escaped(source, index)) {
      quote = character;
    } else if (character === target && depth === 0) {
      return index;
    } else if (character === "(" || character === "[") {
      depth += 1;
    } else if (character === ")" || character === "]") {
      depth -= 1;
    }
  }
  return -1;
};

const matchingClose = (source: string, open: number) => {
  let quote: string | null = null;
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    const character = source[index];
    if (quote) {
      if (character === quote && !escaped(source, index)) quote = null;
      continue;
    }
    if ((character === "\"" || character === "'") && !escaped(source, index)) {
      quote = character;
    } else if (character === "(") {
      depth += 1;
    } else if (character === ")" && --depth === 0) {
      return index;
    }
  }
  return -1;
};

const attrsFromArgs = (args: readonly ScannedArg[]): DslAttribute[] =>
  args.flatMap((arg) => arg.key && arg.keySpan ? [{
    key: arg.key,
    value: arg.value,
    keyStart: arg.keySpan.start,
    valueStart: arg.valueSpan.start,
    valueEnd: arg.valueSpan.end,
    ...(arg.rawValueSpan ? { rawValueSpan: arg.rawValueSpan } : {}),
  }] : []);

const diagnostic = (
  diagnostics: DslCallDiagnostic[],
  message: string,
  span: DslSpan,
  code?: string,
  presentationOrParameters?: DslDiagnosticPresentation | Readonly<Record<string, string | number | boolean>>
) => {
  if (!code) {
    diagnostics.push({ message, span });
    return;
  }
  const presentation = presentationOrParameters && "key" in presentationOrParameters
    ? presentationOrParameters as DslDiagnosticPresentation
    : {
        key: `diagnostic.${code}`,
        ...(presentationOrParameters ? { parameters: presentationOrParameters } : {})
      };
  diagnostics.push({ message, span, code, presentation });
};

/** A call whose `(` never finds its matching `)` (mid-edit, e.g. an unterminated
 * string swallowing the rest of the line). The statement returned alongside this
 * code is a best-effort/degraded one - its call span runs to end of text - kept
 * only so single-line probe parses (dslLineElementStatement) can still resolve
 * already-typed argument spans for completion. Full-document compilation is
 * unaffected: every compile gate rejects on `severity: "error"` regardless of
 * this code, the same as any other diagnostic here. */
export const UNCLOSED_CALL_CODE = "unclosed-call";

const parseName = (source: string, span: DslSpan) => {
  if (span.start === span.end) return { name: "", nameSpan: null };
  return { name: unquoteDslString(source.slice(span.start, span.end)), nameSpan: span };
};

const isQuotedName = (source: string, span: DslSpan | null) => {
  if (!span || span.end - span.start < 2) return false;
  const quote = source[span.start];
  return (quote === "\"" || quote === "'") && source[span.end - 1] === quote;
};

export const matchingSquareClose = (source: string, open: number) => {
  let quote: string | null = null;
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    const character = source[index];
    if (quote) {
      if (character === quote && !escaped(source, index)) quote = null;
      continue;
    }
    if ((character === "\"" || character === "'") && !escaped(source, index)) {
      quote = character;
    } else if (character === "[") {
      depth += 1;
    } else if (character === "]" && --depth === 0) {
      return index;
    }
  }
  return -1;
};

export const topLevelWordIndex = (source: string, word: string, start = 0, end = source.length) => {
  let quote: string | null = null;
  let depth = 0;
  for (let index = start; index < end; index += 1) {
    const character = source[index];
    if (quote) {
      if (character === quote && !escaped(source, index)) quote = null;
      continue;
    }
    if ((character === "\"" || character === "'") && !escaped(source, index)) {
      quote = character;
      continue;
    }
    if (character === "[" || character === "(") {
      depth += 1;
      continue;
    }
    if (character === "]" || character === ")") {
      depth -= 1;
      continue;
    }
    if (depth !== 0 || source.slice(index, index + word.length) !== word) continue;
    const before = source[index - 1];
    const after = source[index + word.length];
    if ((before === undefined || whitespace.test(before)) && (after === undefined || whitespace.test(after))) return index;
  }
  return -1;
};

const parseForCarries = (
  source: string,
  start: number,
  end: number,
  diagnostics: DslCallDiagnostic[]
): DslForCarryClause[] => {
  const carries: DslForCarryClause[] = [];
  let cursor = start;
  while (true) {
    const clauseStart = trimSpan(source, cursor, end);
    if (clauseStart.start === clauseStart.end) break;
    if (source.slice(clauseStart.start, clauseStart.start + 5) !== "carry" ||
        !/\s/.test(source[clauseStart.start + 5] ?? "")) {
      diagnostic(diagnostics, "for ヘッダの本体前には carry 宣言だけを指定できます。", clauseStart, "invalid-for-header");
      break;
    }
    const carryKeywordSpan = { start: clauseStart.start, end: clauseStart.start + 5 };
    let nameStart = carryKeywordSpan.end;
    while (whitespace.test(source[nameStart] ?? "")) nameStart += 1;
    const nameMatch = IDENTIFIER_PATTERN.exec(source.slice(nameStart));
    if (!nameMatch) {
      diagnostic(diagnostics, "carry には名前が必要です。", carryKeywordSpan, "invalid-carry");
      break;
    }
    const nameSpan = { start: nameStart, end: nameStart + nameMatch[0].length };
    const colon = topLevelIndex(source, ":", nameSpan.end);
    if (colon < 0 || colon >= end) {
      diagnostic(diagnostics, "carry には `name: Type = initializer` の型注釈が必要です。", nameSpan, "missing-carry-type");
      break;
    }
    const authoredName = trimSpan(source, nameStart, colon);
    if (authoredName.end !== nameSpan.end) {
      diagnostic(diagnostics, "carry の宣言名には単一の識別子が必要です。", authoredName, "invalid-carry");
      break;
    }
    const equals = topLevelIndex(source, "=", colon + 1);
    if (equals < 0 || equals >= end) {
      diagnostic(diagnostics, "carry には `name: Type = initializer` の初期化式が必要です。", { start: colon, end: colon + 1 }, "missing-carry-initializer");
      break;
    }
    const typeSpan = trimSpan(source, colon + 1, equals);
    const nextCarry = topLevelWordIndex(source, "carry", equals + 1, end);
    const initializerSpan = trimSpan(source, equals + 1, nextCarry >= 0 ? nextCarry : end);
    const typeDiagnostics: { message: string; span: DslSpan; code?: string; presentation?: DslDiagnosticPresentation }[] = [];
    const parsedType = parseDslDeclaredValueType(source, typeSpan, typeDiagnostics);
    diagnostics.push(...typeDiagnostics);
    if (typeSpan.start === typeSpan.end) {
      diagnostic(diagnostics, "carry には空でない型注釈が必要です。", { start: colon, end: colon + 1 }, "missing-carry-type");
    }
    if (initializerSpan.start === initializerSpan.end) {
      diagnostic(diagnostics, "carry の初期化式には値が必要です。", { start: equals, end: equals + 1 }, "missing-carry-initializer");
    }
    const payloadSpans: Record<string, DslSpan> = {
      name: nameSpan,
      type: typeSpan,
      initializer: initializerSpan
    };
    carries.push({
      name: unquoteDslString(source.slice(nameSpan.start, nameSpan.end)),
      nameSpan,
      typeSpan,
      typeText: source.slice(typeSpan.start, typeSpan.end),
      valueType: parsedType.valueType,
      choiceOptionSpans: parsedType.choiceOptionSpans,
      initializer: source.slice(initializerSpan.start, initializerSpan.end),
      initializerSpan,
      carryKeywordSpan,
      payloadSpans
    });
    cursor = nextCarry >= 0 ? nextCarry : end;
  }
  return carries;
};

type ParsedNameWithModifiers = ReturnType<typeof parseName> & {
  modifierNames: string[];
  modifierNameSpans: DslSpan[];
  layerReference?: string;
  layerReferenceSpan?: DslSpan;
};

export const parseLayerMembership = (
  source: string,
  span: DslSpan,
  diagnostics: DslCallDiagnostic[]
): Pick<ParsedNameWithModifiers, "layerReference" | "layerReferenceSpan"> => {
  const clause = trimSpan(source, span.start, span.end);
  const keyword = /^in(?=\s|$)/.exec(source.slice(clause.start, clause.end));
  if (!keyword) {
    diagnostic(diagnostics, "レイヤー所属は `in layer` の形式で指定してください。", clause, "layer-membership-invalid-clause");
    return {};
  }
  const referenceSpan = trimSpan(source, clause.start + keyword[0].length, clause.end);
  if (referenceSpan.start === referenceSpan.end) {
    diagnostic(diagnostics, "`in` の後にレイヤー参照が必要です。", { start: clause.start, end: clause.end }, "layer-membership-reference-required");
    return {};
  }
  const parsed = parseDslSourceReference(source.slice(referenceSpan.start, referenceSpan.end));
  if (
    parsed.kind !== "valid" ||
    parsed.reference.path.absolute ||
    parsed.reference.path.segments.length !== 1 ||
    parsed.reference.occurrenceIndex !== null ||
    parsed.reference.property !== null
  ) {
    diagnostic(diagnostics, "レイヤー所属には単一のレイヤー名が必要です。", referenceSpan, "layer-membership-invalid-reference");
    return {};
  }
  return {
    layerReference: parsed.reference.path.segments[0],
    layerReferenceSpan: referenceSpan
  };
};

export const parseNameWithModifiers = (
  source: string,
  span: DslSpan,
  diagnostics: DslCallDiagnostic[],
  allowLayerMembership = false,
  allowAnonymousStyle = false
): ParsedNameWithModifiers => {
  const layerAt = allowLayerMembership ? topLevelWordIndex(source, "in", span.start, span.end) : -1;
  const nameAndStyleEnd = layerAt >= 0 ? layerAt : span.end;
  const layerMembership = layerAt >= 0
    ? parseLayerMembership(source, { start: layerAt, end: span.end }, diagnostics)
    : {};
  const listOpen = topLevelIndex(source, "[", span.start);
  if (listOpen < 0 || listOpen >= nameAndStyleEnd) {
    const nameSpan = trimSpan(source, span.start, nameAndStyleEnd);
    return { ...parseName(source, nameSpan), modifierNames: [], modifierNameSpans: [], ...layerMembership };
  }

  const nameSpan = trimSpan(source, span.start, listOpen);
  if (!allowAnonymousStyle && nameSpan.start === nameSpan.end) {
    diagnostic(diagnostics, "この宣言でstyle参照を指定するには名前が必要です。", { start: listOpen, end: listOpen + 1 }, "style-reference-name-required");
  }
  return {
    ...parseName(source, nameSpan),
    ...parseModifierReferenceList(source, listOpen, nameAndStyleEnd, diagnostics),
    ...layerMembership
  };
};

/** A lexical name can be legal in other roles yet be parsed as a modifier or
 * clause in a drawable declaration head. Reuse the drawable head grammar
 * rather than inventing a second reserved-word list. */
export const isAuthoredDrawableDeclarationName=(name:string):boolean=>{
  if(!isAuthoredDslName(name))return false;
  const diagnostics:DslCallDiagnostic[]=[];
  const parsed=parseNameWithModifiers(name,{start:0,end:name.length},diagnostics,true,true);
  return diagnostics.length===0&&parsed.name===name&&parsed.modifierNames.length===0&&parsed.layerReference===undefined;
};

/** One grammar and range projection for every authored Style selector list. */
export const parseModifierReferenceList = (
  source: string,
  listOpen: number,
  listEnd: number,
  diagnostics: DslCallDiagnostic[]
): Pick<ParsedNameWithModifiers, "modifierNames" | "modifierNameSpans"> => {
  const close = matchingSquareClose(source, listOpen);
  if (close < 0 || close > listEnd) {
    diagnostic(diagnostics, "style参照リストの「[」が閉じられていません。", { start: listOpen, end: listOpen + 1 }, "style-reference-list-unclosed");
    return { modifierNames: [], modifierNameSpans: [] };
  }
  const tail = trimSpan(source, close + 1, listEnd);
  if (tail.start < tail.end) {
    diagnostic(diagnostics, "style参照リストの後に余分なトークンがあります。", tail, "style-reference-list-trailing-token");
  }

  const scanned = scanCallArgs(source, { start: listOpen + 1, end: close });
  diagnostics.push(...scanned.errors);
  const modifierNames: string[] = [];
  const modifierNameSpans: DslSpan[] = [];
  for (const arg of scanned.args) {
    if (arg.key !== null) {
      diagnostic(diagnostics, "style参照リストには名前だけを書いてください。", arg.keySpan ?? arg.valueSpan, "style-reference-named-argument");
      continue;
    }
    if (isQuotedName(source, arg.valueSpan)) {
      diagnostic(diagnostics, "style参照名に引用符は使えません。", arg.valueSpan, "quoted-identifier-not-allowed");
      continue;
    }
    const name = arg.value;
    if (!isBareDslName(name)) {
      diagnostic(diagnostics, "style参照名が空、または不正です。", arg.valueSpan, "style-reference-invalid-name");
      continue;
    }
    modifierNames.push(name);
    modifierNameSpans.push(arg.valueSpan);
  }
  return { modifierNames, modifierNameSpans };
};

const retiredTransformCopy = (diagnostics: DslCallDiagnostic[], span: DslSpan) =>
  diagnostic(
    diagnostics,
    "transformCopy の旧構文は廃止されました。transformCopy 名前(startPoint: ..., parts: [パーツ名: コピー元]) を使用してください。",
    span,
    "retired-transform-copy-construction"
  );

const validateArgs = (
  category: string,
  construction: string,
  categorySpan: DslSpan,
  constructionSpan: DslSpan | null,
  args: ScannedArg[],
  diagnostics: DslCallDiagnostic[],
  payloadSpans: Record<string, DslSpan>,
  allowCommonArguments = true
) => {
  if (category === "use") return null;
  const spec = constructionFor(category, construction);
  const categoryCandidates = constructionCandidatesFor(category);
  if (categoryCandidates.length === 0) {
    diagnostic(diagnostics, `未知の category「${category}」です。`, categorySpan, "unknown-category", { category });
    return null;
  }
  if (!spec) {
    if (construction === "transformCopy") {
      retiredTransformCopy(diagnostics, constructionSpan ?? categorySpan);
      return null;
    }
    const bare = bareConstructionFor(construction);
    if (bare) {
      diagnostic(
        diagnostics,
        `「${construction}」は名前なしの単独文になりました。「${category} ${construction} = ...」ではなく「${construction}(…)」と書いてください。`,
        constructionSpan ?? categorySpan,
        "bare-construction-not-call",
        { category, construction }
      );
      return null;
    }
    const categories = categoriesForConstruction(construction);
    const candidates = categoryCandidates.map((candidate) => candidate.construction).filter(Boolean).join("、") || "なし";
    const message = categories.length > 0
      ? `category「${category}」と construction「${construction}」の組み合わせは不一致です。使用できる category: ${categories.join("、")}。${category} の候補: ${candidates}。`
      : `category「${category}」に construction「${construction}」はありません。候補: ${candidates}。`;
    if (categories.length > 0) {
      diagnostic(diagnostics, message, constructionSpan ?? categorySpan, CONSTRUCTION_CATEGORY_MISMATCH_CODE,
        { category, construction, categories: categories.join(", "), candidates });
    } else {
      diagnostics.push(unknownConstructionDiagnostic(category, construction, constructionSpan ?? categorySpan, message, candidates));
    }
    return null;
  }

  validateScannedArgs(category, construction, categorySpan, constructionSpan, args,
    diagnostics, payloadSpans, spec.args, category === "transformation" || !allowCommonArguments ? spec.args : [...spec.args, ...commonArgSpecs],
    spec.exclusiveGroups ?? []);
  return spec;
};

const validateScannedArgs = (
  category: string,
  construction: string,
  categorySpan: DslSpan,
  constructionSpan: DslSpan | null,
  args: readonly ScannedArg[],
  diagnostics: DslCallDiagnostic[],
  payloadSpans: Record<string, DslSpan>,
  argumentSpecs: readonly DslArgSpec[],
  allowedSpecs: readonly DslArgSpec[],
  exclusiveGroups: readonly (readonly string[])[]
) => {
  const positional = argumentSpecs.find((arg) => arg.positional);
  const allowed = new Map<string, DslArgSpec>(allowedSpecs.map((arg) => [arg.arg, arg]));
  const seen = new Set<string>();
  for (const arg of args) {
    if (arg.key === null) {
      if (!positional) {
        diagnostic(
          diagnostics,
          `category「${category}」の construction「${construction}」は位置引数を受け付けません。`,
          arg.valueSpan,
          "construction-positional-argument-not-accepted",
          { category, construction }
        );
      } else {
        payloadSpans[positional.arg] = arg.valueSpan;
      }
      continue;
    }
    if (!allowed.has(arg.key)) {
      diagnostics.push(unknownConstructionArgumentDiagnostic(construction, arg.key, [...allowed.keys()], arg.keySpan!,
        `construction「${construction}」に引数「${arg.key}」はありません。候補: ${[...allowed.keys()].join("、")}。`));
      continue;
    }
    if (arg.key === positional?.arg) {
      const message = args.some((item) => item.key === null)
        ? `位置引数「${arg.key}」が重複しています。`
        : `位置引数「${arg.key}」は名前付き引数として指定できません。`;
      diagnostic(
        diagnostics,
        message,
        arg.keySpan!,
        args.some((item) => item.key === null)
          ? "construction-positional-argument-duplicate"
          : "construction-positional-argument-named",
        { argument: arg.key }
      );
      continue;
    }
    if (seen.has(arg.key)) {
      diagnostic(diagnostics, `引数「${arg.key}」が重複しています。`, arg.keySpan!, "construction-argument-duplicate", { argument: arg.key });
      continue;
    }
    if (arg.key === "color" && category === MUTATION_CATEGORY) {
      diagnostic(
        diagnostics,
        `${construction} は自身の図形を持たないため color を指定できません。`,
        arg.valueSpan,
        "color-unsupported",
        { key: "diagnostic.color-unsupported", parameters: { construction } }
      );
      continue;
    }
    seen.add(arg.key);
    payloadSpans[arg.key] = arg.valueSpan;
  }
  for (const required of argumentSpecs.filter((arg) => arg.required)) {
    const supplied = required.positional
      ? args.some((arg) => arg.key === null)
      : args.some((arg) => arg.key === required.arg);
    if (!supplied) {
      diagnostic(
        diagnostics,
        `construction「${construction}」には必須引数「${required.arg}」が必要です。`,
        constructionSpan ?? categorySpan,
        "missing-construction-argument",
        { construction, argument: required.arg }
      );
    }
  }
  for (const group of exclusiveGroups) {
    if (group.every((key) => args.some((arg) => arg.key === key))) {
      const span = args.find((arg) => arg.key === group.at(-1))?.keySpan ?? constructionSpan ?? categorySpan;
      diagnostic(
        diagnostics,
        `引数「${group.join("」と「")}」は同時に指定できません。`,
        span,
        "exclusive-construction-arguments",
        { arguments: group.join(", ") }
      );
    }
  }
};

const rangeKeys = ["min", "max", "step"] as const;
export type DslValueForRange = Readonly<Record<(typeof rangeKeys)[number], { text: string; span: DslSpan }>>;

/** Use the shared call scanner and required statement-for numeric slots.
 * Value-for admits neither a positional argument nor common attributes. */
export const parseDslValueForRangeCall = (source: string, span: DslSpan): {
  end: number;
  range: DslValueForRange | null;
  diagnostics: DslCallDiagnostic[];
} | null => {
  const prefix = /^range\s*\(/u.exec(source.slice(span.start, span.end));
  if (!prefix) return null;
  const nameSpan = { start: span.start, end: span.start + "range".length };
  const open = span.start + prefix[0].length - 1;
  const close = matchingDslDelimiter(source, open, span.end);
  const diagnostics: DslCallDiagnostic[] = [];
  if (close < 0) {
    diagnostic(diagnostics, "range 呼び出しの「(」が閉じられていません。", { start: open, end: open + 1 }, "unclosed-range-call");
    return { end: span.end, range: null, diagnostics };
  }
  const scanned = scanCallArgs(source, { start: open + 1, end: close });
  diagnostics.push(...scanned.errors);
  const argumentSpecs = constructionFor("for", "")!.args.filter(spec =>
    rangeKeys.some(key => key === spec.arg)
  );
  const spans: Record<string, DslSpan> = {};
  validateScannedArgs("for", "range", nameSpan, nameSpan, scanned.args, diagnostics,
    spans, argumentSpecs, argumentSpecs, []);
  if (diagnostics.length || rangeKeys.some(key => !spans[key])) {
    return { end: close + 1, range: null, diagnostics };
  }
  const bound = (key: (typeof rangeKeys)[number]) => ({
    text: source.slice(spans[key]!.start, spans[key]!.end),
    span: spans[key]!
  });
  return { end: close + 1, range: { min: bound("min"), max: bound("max"), step: bound("step") }, diagnostics };
};

/** Parse one registry-backed `construction(...)` invocation.
 *
 * `spanOffset` is only for projecting the scanner's exact local spans into a
 * declaration's source line.  The scanner, registry lookup, and argument
 * validation remain the same owners used by element calls.
 */
export const parseDslConstructionInvocation = (
  source: string,
  { spanOffset = 0, spec: selectedSpec, allowCommonArguments = true }: ParseDslConstructionInvocationOptions = {}
): DslConstructionInvocationParseResult => {
  const diagnostics: DslCallDiagnostic[] = [];
  const head = source.match(identifier);
  if (!head) {
    diagnostic(diagnostics, "construction が必要です。", { start: spanOffset, end: spanOffset }, "missing-construction");
    return { invocation: null, diagnostics };
  }
  const construction = head[0];
  const constructionSpan = { start: spanOffset, end: spanOffset + construction.length };
  let open = construction.length;
  while (whitespace.test(source[open] ?? "")) open += 1;
  if (source[open] !== "(") {
    diagnostic(diagnostics, "construction の後には「(」が必要です。", { start: spanOffset + open, end: spanOffset + open }, "missing-construction-call-open");
    return { invocation: null, diagnostics };
  }
  const close = matchingClose(source, open);
  if (close < 0) {
    diagnostic(diagnostics, "呼び出しの「(」が閉じられていません。", { start: spanOffset + open, end: spanOffset + open + 1 }, UNCLOSED_CALL_CODE);
  }
  const callSpan = { start: open + 1, end: close >= 0 ? close : source.length };
  const scanned = scanCallArgs(source, callSpan);
  diagnostics.push(...scanned.errors);
  if (construction === "bezier") {
    const knots = scanned.args.find(arg => arg.key === "intermediates");
    if (knots) diagnostics.push(...parseBezierKnots(source, knots.valueSpan).diagnostics);
  }
  const categories = categoriesForConstruction(construction);
  const category = selectedSpec?.category ?? categories[0];
  const payloadSpans: Record<string, DslSpan> = {};
  if (construction === "transformCopy") {
    retiredTransformCopy(diagnostics, { start: 0, end: construction.length });
  } else if (!category) {
    diagnostics.push(unknownConstructionDiagnostic("geometry", construction, { start: 0, end: construction.length },
      `未知の construction「${construction}」です。`));
  } else {
    validateArgs(category, construction, { start: 0, end: construction.length }, { start: 0, end: construction.length },
      scanned.args, diagnostics, payloadSpans, allowCommonArguments);
  }
  const projectSpan = (span: DslSpan): DslSpan => ({ start: span.start + spanOffset, end: span.end + spanOffset });
  const projectedDiagnostics = diagnostics.map((item) => ({ ...item, span: projectSpan(item.span) }));
  return {
    invocation: {
      construction,
      constructionSpan,
      callSpan: projectSpan(callSpan),
      args: scanned.args.map((arg) => ({
        ...arg,
        ...(arg.keySpan ? { keySpan: projectSpan(arg.keySpan) } : {}),
        valueSpan: projectSpan(arg.valueSpan),
        ...(arg.rawValueSpan ? { rawValueSpan: projectSpan(arg.rawValueSpan) } : {})
      })),
      payloadSpans: Object.fromEntries(Object.entries(payloadSpans).map(([key, span]) => [key, projectSpan(span)])),
      categories,
      category: category ?? null,
      elementType: category ? constructionFor(category, construction)?.elementType ?? null : null,
      ...(category && constructionFor(category, construction)?.pureValueInterface
        ? { pureValueInterface: constructionFor(category, construction)!.pureValueInterface }
        : {})
    },
    diagnostics: projectedDiagnostics
  };
};

const callStatement = (
  source: string,
  category: string,
  keywordSpan: DslSpan,
  name: ParsedNameWithModifiers,
  construction: string,
  constructionSpan: DslSpan | null,
  callSpan: DslSpan,
  opensBlock: boolean,
  diagnostics: DslCallDiagnostic[],
) => {
  const scanned = scanCallArgs(source, callSpan);
  diagnostics.push(...scanned.errors);
  const payloadSpans: Record<string, DslSpan> = {};
  if (construction === "bezier") {
    const knots = scanned.args.find(arg => arg.key === "intermediates");
    if (knots) diagnostics.push(...parseBezierKnots(source, knots.valueSpan).diagnostics);
  }
  const spec = validateArgs(category, construction, keywordSpan, constructionSpan, scanned.args, diagnostics, payloadSpans);
  return {
    category,
    construction,
    elementType: spec?.elementType ?? null,
    ...name,
    keywordSpan,
    constructionSpan,
    args: scanned.args,
    attrs: attrsFromArgs(scanned.args),
    payloadSpans,
    modifierNames: name.modifierNames,
    modifierNameSpans: name.modifierNameSpans,
    opensBlock,
  } satisfies DslCallStatement;
};

const transformationCallStatement = (
  source: string,
  keywordSpan: DslSpan,
  construction: string,
  constructionSpan: DslSpan,
  callSpan: DslSpan,
  targets: DslTransformationTargetSyntax[],
  targetSpan: DslSpan,
  stageName: string | null,
  stageNameSpan: DslSpan | null,
  diagnostics: DslCallDiagnostic[]
) => ({
  ...callStatement(
    source,
    "transformation",
    keywordSpan,
    { name: "", nameSpan: null, modifierNames: [], modifierNameSpans: [] },
    construction,
    constructionSpan,
    callSpan,
    false,
    diagnostics
  ),
  transformationTargets: targets,
  transformationTargetSpan: targetSpan,
  transformationCallSpan: callSpan,
  stageName,
  stageNameSpan
} satisfies DslCallStatement);

const parseTransformationStatement = (
  logicalText: string,
  keywordSpan: DslSpan,
  operation: string,
  options: ParseDslCallOptions,
  diagnostics: DslCallDiagnostic[]
): DslCallStatement | null => {
  let open = keywordSpan.end;
  while (whitespace.test(logicalText[open] ?? "")) open += 1;
  const completeHeaderEnd = topLevelIndex(logicalText, "(", open);
  // Mid-edit list recovery: its missing `]` must not swallow the operation
  // arguments or stage into the target's editable range.
  const headerEnd = completeHeaderEnd < 0 && logicalText[open] === "["
    ? topLevelIndex(logicalText, "(", open + 1) : completeHeaderEnd;
  const header = trimSpan(logicalText, open, headerEnd >= 0 ? headerEnd : logicalText.length);
  const completeAsAt = topLevelWordIndex(logicalText, "as", header.start, header.end);
  const asAt = completeAsAt < 0 && logicalText[header.start] === "[" && matchingSquareClose(logicalText, header.start) < 0
    ? topLevelWordIndex(logicalText, "as", header.start + 1, header.end) : completeAsAt;
  const targetEnd = asAt >= 0 ? asAt : header.end;
  const targetSpan = trimSpan(logicalText, header.start, targetEnd);
  // Keep an empty hole before any existing stage separator whitespace.
  // Trimming both sides to `as` would concatenate a picked selector with it.
  if (targetSpan.start === targetSpan.end && keywordSpan.end + 1 < targetSpan.start) {
    targetSpan.start = keywordSpan.end + 1;
    targetSpan.end = targetSpan.start;
  }
  const targets: DslTransformationTargetSyntax[] = [];

  if (targetSpan.start >= targetSpan.end) {
    diagnostic(diagnostics, `${operation} の括弧の前に target selector が必要です（例: ${operation} AB(...)）。旧 call-shaped mutation は使えません。`, keywordSpan, "malformed-transformation-target");
  } else if (logicalText[targetSpan.start] === "[") {
    const closeTarget = matchingSquareClose(logicalText, targetSpan.start);
    if (closeTarget < 0 || closeTarget >= targetSpan.end) {
      diagnostic(diagnostics, "transformation target list の「[」が閉じられていません。", targetSpan, "malformed-transformation-target");
    } else {
      const tail = trimSpan(logicalText, closeTarget + 1, targetSpan.end);
      if (tail.start < tail.end) diagnostic(diagnostics, "transformation target list の後に余分なトークンがあります。", tail, "malformed-transformation-target");
      const scannedTargets = scanCallArgs(logicalText, { start: targetSpan.start + 1, end: closeTarget });
      diagnostics.push(...scannedTargets.errors);
      for (const target of scannedTargets.args) {
        if (target.key !== null) {
          diagnostic(diagnostics, "transformation target list には名前なしの target だけを書いてください。", target.keySpan ?? target.valueSpan, "malformed-transformation-target");
          continue;
        }
        const span = trimSpan(logicalText, target.valueSpan.start, target.valueSpan.end);
        if (span.start === span.end) {
          diagnostic(diagnostics, "空の transformation target は指定できません。", target.valueSpan, "malformed-transformation-target");
          continue;
        }
        targets.push({ source: logicalText.slice(span.start, span.end), span });
      }
    }
  } else {
    const rawTarget = logicalText.slice(targetSpan.start, targetSpan.end);
    targets.push({ source: rawTarget, span: targetSpan });
  }

  for (const target of targets) {
    // This exact token is an authored hole, not a selector. It gains a
    // typed editor phase only if the document proves its standalone root scope.
    const layout = rootStageReferenceLayoutFor(operation);
    if (layout && target.source === "<?>" && (layout.headerList || (targets.length === 1 &&
        target.span.start === targetSpan.start && target.span.end === targetSpan.end))) continue;
    if (options.stagedAuthoredEndpoint && parseDslAuthoredTransformationTarget(target.source)) continue;
    const parsed = parseDslSourceReference(target.source);
    if (parsed.kind !== "valid") {
      diagnostic(
        diagnostics,
        `transformation target が不正です: ${target.source}`,
        { start: target.span.start + parsed.range.start, end: target.span.start + parsed.range.end },
        "malformed-transformation-target",
        { target: target.source }
      );
    }
  }

  const stageName = null;
  const stageNameSpan = null;
  if (asAt >= 0) {
    diagnostic(diagnostics, "transformation の `as` stage は廃止されました。", { start: asAt, end: header.end }, "malformed-transformation-target");
  }

  if (headerEnd < 0) {
    diagnostic(diagnostics, `${operation} には引数括弧が必要です。`, keywordSpan, "missing-transformation-call-open", { operation });
    return transformationCallStatement(logicalText, keywordSpan, operation, keywordSpan, { start: logicalText.length, end: logicalText.length }, targets, targetSpan, stageName, stageNameSpan, diagnostics);
  }
  const close = matchingClose(logicalText, headerEnd);
  if (close < 0) {
    diagnostic(diagnostics, "呼び出しの「(」が閉じられていません。", { start: headerEnd, end: headerEnd + 1 }, UNCLOSED_CALL_CODE);
    return transformationCallStatement(logicalText, keywordSpan, operation, keywordSpan, { start: headerEnd + 1, end: logicalText.length }, targets, targetSpan, stageName, stageNameSpan, diagnostics);
  }
  const tail = trimSpan(logicalText, close + 1, logicalText.length);
  if (tail.start < tail.end) diagnostic(diagnostics, "呼び出しの「)」の後に余分なトークンがあります。", tail, "trailing-token-after-call");
  if (options.opensBlock) diagnostic(diagnostics, `${operation} の呼び出しはブロックを開けません。`, keywordSpan, "call-block-not-allowed", { category: operation });
  return transformationCallStatement(logicalText, keywordSpan, operation, keywordSpan, { start: headerEnd + 1, end: close }, targets, targetSpan, stageName, stageNameSpan, diagnostics);
};

export const parseDslCallStatement = (
  logicalText: string,
  options: ParseDslCallOptions = {},
): DslCallParseResult => {
  const diagnostics: DslCallDiagnostic[] = [];
  const categoryMatch = logicalText.match(identifier);
  if (!categoryMatch) {
    diagnostic(diagnostics, "文は category から始めてください。", { start: 0, end: 0 }, "missing-category");
    return { statement: null, diagnostics };
  }
  const category = categoryMatch[0];
  const keywordSpan = { start: 0, end: category.length };
  const afterCategory = trimSpan(logicalText, category.length, logicalText.length);
  const isContainer = containerCategories.has(category);
  const equals = topLevelIndex(logicalText, "=", afterCategory.start);

  if (isContainer) {
    // nui1's for header is deliberately normalized into the existing `for`
    // construction representation: the iterator remains the construction's
    // positional `variable` argument, while range(...) contributes the same
    // named min/max/step arguments used by the existing forGroup runtime.
    // This is a syntax lowering only; it does not introduce another loop AST
    // || runtime.
    if (category === "for") {
      const forHeader = logicalText.slice(afterCategory.start).match(/^([A-Za-z_][A-Za-z0-9_]*)\s+in\s+/);
      if (forHeader) {
        const variableStart = afterCategory.start + forHeader[0].indexOf(forHeader[1]);
        const variableSpan = { start: variableStart, end: variableStart + forHeader[1].length };
        if (getBuiltinConstantDefinition(forHeader[1])) {
          diagnostic(diagnostics, `組み込み定数「${forHeader[1]}」は反復変数名に使えません。`,
            variableSpan, "reserved-builtin-constant-name", { name: forHeader[1] });
        }
        const sourceStart = afterCategory.start + forHeader[0].length;
        const brace = topLevelIndex(logicalText, "{", sourceStart);
        const headerEnd = brace >= 0 ? brace : logicalText.length;
        const afterBrace = brace >= 0 ? trimSpan(logicalText, brace + 1, logicalText.length) : null;
        const inlineBlock = brace >= 0 && afterBrace!.start === afterBrace!.end;
        if (brace >= 0 && !inlineBlock) diagnostic(diagnostics, "「{」の後に余分なトークンがあります。", afterBrace!, "trailing-token-after-block");
        const opensBlock = Boolean(options.opensBlock || inlineBlock);
        if (!opensBlock) diagnostic(diagnostics, "for にはブロックが必要です。", keywordSpan, "missing-block", { category: "for" });

        const rangeMatch = logicalText.slice(sourceStart, headerEnd).match(/^range\s*\(/);
        if (rangeMatch) {
          const rangeOpen = sourceStart + rangeMatch[0].lastIndexOf("(");
          const close = matchingClose(logicalText, rangeOpen);
          if (close < 0) diagnostic(diagnostics, "range 呼び出しの「(」が閉じられていません。", { start: rangeOpen, end: rangeOpen + 1 }, "unclosed-range-call");
          const scanned = scanCallArgs(
            logicalText,
            { start: rangeOpen + 1, end: close >= 0 ? close : headerEnd }
          );
          diagnostics.push(...scanned.errors);
          scanned.args.unshift({ key: null, keySpan: null, value: forHeader[1], valueSpan: variableSpan });
          const payloadSpans: Record<string, DslSpan> = {};
          const spec = validateArgs("for", "", keywordSpan, null, scanned.args, diagnostics, payloadSpans);
          const carryStart = close >= 0 ? close + 1 : headerEnd;
          const carries = parseForCarries(logicalText, carryStart, headerEnd, diagnostics);
          const statement = {
            category: "for",
            construction: "",
            elementType: spec?.elementType ?? null,
            name: "",
            nameSpan: null,
            keywordSpan,
            constructionSpan: null,
            args: scanned.args,
            attrs: attrsFromArgs(scanned.args),
            payloadSpans,
            modifierNames: [],
            modifierNameSpans: [],
            opensBlock,
            forCarries: carries
          } satisfies DslCallStatement;
          return { statement, diagnostics };
        }

        const firstCarry = topLevelWordIndex(logicalText, "carry", sourceStart, headerEnd);
        const sourceSpan = trimSpan(logicalText, sourceStart, firstCarry >= 0 ? firstCarry : headerEnd);
        if (sourceSpan.start === sourceSpan.end) {
          diagnostic(diagnostics, "for には range(...) または collection source が必要です。", { start: sourceStart, end: sourceStart }, "missing-for-source");
        }
        const carries = parseForCarries(logicalText, firstCarry >= 0 ? firstCarry : headerEnd, headerEnd, diagnostics);
        const payloadSpans: Record<string, DslSpan> = { variable: variableSpan };
        if (sourceSpan.start < sourceSpan.end) payloadSpans.source = sourceSpan;
        const statement = {
          category: "for",
          construction: "",
          elementType: "forGroup" as const,
          name: "",
          nameSpan: null,
          keywordSpan,
          constructionSpan: null,
          args: [{ key: null, keySpan: null, value: forHeader[1], valueSpan: variableSpan }],
          attrs: [],
          payloadSpans,
          modifierNames: [],
          modifierNameSpans: [],
          opensBlock,
          forSource: logicalText.slice(sourceSpan.start, sourceSpan.end),
          forSourceSpan: sourceSpan,
          forCarries: carries
        } satisfies DslCallStatement;
        return { statement, diagnostics };
      }
    }
    const brace = topLevelIndex(logicalText, "{", afterCategory.start);
    const headerEnd = brace >= 0 ? brace : logicalText.length;
    const afterBrace = brace >= 0 ? trimSpan(logicalText, brace + 1, logicalText.length) : null;
    const inlineBlock = brace >= 0 && afterBrace!.start === afterBrace!.end;
    if (brace >= 0 && !inlineBlock) diagnostic(diagnostics, "「{」の後に余分なトークンがあります。", afterBrace!, "trailing-token-after-block");
    const openCandidate = topLevelIndex(logicalText, "(", afterCategory.start);
    const open = openCandidate >= 0 && openCandidate < headerEnd ? openCandidate : -1;
    const headerEquals = topLevelIndex(logicalText, "=", afterCategory.start);
    if (headerEquals >= 0 && (open < 0 || headerEquals < open)) {
      diagnostic(diagnostics, `${category} ヘッダでは「=」を使えません。`, { start: headerEquals, end: headerEquals + 1 }, "container-header-equals-not-allowed", { category });
    }
    const beforeCall = trimSpan(logicalText, afterCategory.start, open >= 0 ? open : headerEnd);
    if (category === "if" && beforeCall.start < beforeCall.end) {
      diagnostic(diagnostics, "if は `if (condition) { ... }` の形式で書いてください。", beforeCall, "invalid-if-header");
    }
    if (category === "for") {
      diagnostic(diagnostics, "for は `for i in range(...) { ... }` の形式で書いてください。", beforeCall.start < beforeCall.end ? beforeCall : keywordSpan, "invalid-for-header");
    }
    const name = category === "if"
      ? { ...parseName(logicalText, beforeCall), modifierNames: [], modifierNameSpans: [] }
      : parseNameWithModifiers(logicalText, beforeCall, diagnostics, category === "group", category === "group");
    const close = open >= 0 ? matchingClose(logicalText, open) : -1;
    const tail = close >= 0 ? trimSpan(logicalText, close + 1, headerEnd) : { start: headerEnd, end: headerEnd };
    if (close >= headerEnd && close >= 0) diagnostic(diagnostics, "呼び出しの「)」の後に余分なトークンがあります。", { start: headerEnd, end: close + 1 }, "trailing-token-after-call");
    if (tail.start < tail.end) diagnostic(diagnostics, "呼び出しの「)」の後に余分なトークンがあります。", tail, "trailing-token-after-call");
    const opensBlock = Boolean(options.opensBlock || inlineBlock);
    if (!opensBlock) diagnostic(diagnostics, `${category} にはブロックが必要です。`, keywordSpan, "missing-block", { category });
    if ((category === "if" || category === "for") && open < 0) diagnostic(diagnostics, `${category} には括弧内の引数が必要です。`, keywordSpan, "missing-container-call-arguments", { category });
    if (open >= 0 && close < 0) diagnostic(diagnostics, "呼び出しの「(」が閉じられていません。", { start: open, end: open + 1 }, UNCLOSED_CALL_CODE);
    const callSpan = { start: open >= 0 ? open + 1 : logicalText.length, end: close >= 0 ? close : logicalText.length };
    return { statement: callStatement(logicalText, category, keywordSpan, name, "", null, callSpan, opensBlock, diagnostics), diagnostics };
  }

  if (constructionFor("transformation", category)) {
    return { statement: parseTransformationStatement(logicalText, keywordSpan, category, options, diagnostics), diagnostics };
  }

  // A mutation statement (edge/extend/move/mirrorMove/reverse) rewrites an
  // already-declared element's geometry in place instead of declaring its
  // own, so it has no `<category> <name> =` head: the construction keyword
  // itself leads the statement && doubles as its own construction token.
  const bareSpec = bareConstructionFor(category);
  if (bareSpec) {
    const bareName = { name: "", nameSpan: null, modifierNames: [], modifierNameSpans: [] };
    let open = keywordSpan.end;
    while (whitespace.test(logicalText[open] ?? "")) open += 1;
    if (logicalText[open] !== "(") {
      diagnostic(diagnostics, `${category} は「${category}(引数…)」の形式で書いてください。`, { start: open, end: open }, "bare-call-shape", { category });
      return { statement: null, diagnostics };
    }
    const close = matchingClose(logicalText, open);
    if (close < 0) {
      diagnostic(diagnostics, "呼び出しの「(」が閉じられていません。", { start: open, end: open + 1 }, UNCLOSED_CALL_CODE);
      const statement = callStatement(
        logicalText, MUTATION_CATEGORY, keywordSpan, bareName, category, keywordSpan,
        { start: open + 1, end: logicalText.length }, false, diagnostics
      );
      return { statement, diagnostics };
    }
    const tail = trimSpan(logicalText, close + 1, logicalText.length);
    if (tail.start < tail.end) diagnostic(diagnostics, "呼び出しの「)」の後に余分なトークンがあります。", tail, "trailing-token-after-call");
    if (options.opensBlock) diagnostic(diagnostics, `${category} の呼び出しはブロックを開けません。`, keywordSpan, "call-block-not-allowed", { category });
    const statement = callStatement(
      logicalText, MUTATION_CATEGORY, keywordSpan, bareName, category, keywordSpan,
      { start: open + 1, end: close }, false, diagnostics
    );
    return { statement, diagnostics };
  }

  if (equals < 0) {
    diagnostic(diagnostics, "要素文には「=」が必要です。", keywordSpan, "missing-element-equals");
    return { statement: null, diagnostics };
  }
  const name = parseNameWithModifiers(
    logicalText,
    trimSpan(logicalText, afterCategory.start, equals),
    diagnostics,
    isGeometryDeclarationCategory(category),
    isGeometryDeclarationCategory(category) && !options.requireStyleName
  );
  if (isGeometryDeclarationCategory(category) && isQuotedName(logicalText, name.nameSpan)) {
    diagnostic(
      diagnostics,
      "geometry の宣言名に引用符は使えません。",
      name.nameSpan!,
      "quoted-identifier-not-allowed"
    );
  }
  const constructionStart = trimSpan(logicalText, equals + 1, logicalText.length).start;
  const constructionMatch = logicalText.slice(constructionStart).match(identifier);
  if (!constructionMatch) {
    diagnostic(diagnostics, "「=」の後に construction が必要です。", { start: constructionStart, end: constructionStart }, "missing-element-construction");
    return { statement: null, diagnostics };
  }
  const construction = constructionMatch[0];
  const constructionSpan = { start: constructionStart, end: constructionStart + construction.length };
  let open = constructionSpan.end;
  while (whitespace.test(logicalText[open] ?? "")) open += 1;
  if (logicalText[open] !== "(") {
    diagnostic(diagnostics, "construction の後には「(」が必要です。", { start: open, end: open }, "missing-construction-call-open");
    return { statement: null, diagnostics };
  }
  const close = matchingClose(logicalText, open);
  if (close < 0) {
    diagnostic(diagnostics, "呼び出しの「(」が閉じられていません。", { start: open, end: open + 1 }, UNCLOSED_CALL_CODE);
    // Degraded statement, mirroring the container branch above: the call span
    // runs to end of text so already-typed argument spans (e.g. a `text:`
    // value mid-template-hole) are still resolvable for completion, even
    // though this line can never compile (severity is still "error").
    const statement = callStatement(
      logicalText, category, keywordSpan, name, construction, constructionSpan,
      { start: open + 1, end: logicalText.length }, false, diagnostics
    );
    return { statement, diagnostics };
  }
  const tail = trimSpan(logicalText, close + 1, logicalText.length);
  const inlineBlock = tail.start < tail.end && logicalText.slice(tail.start, tail.end) === "{";
  if (tail.start < tail.end && !inlineBlock) diagnostic(diagnostics, "呼び出しの「)」の後に余分なトークンがあります。", tail, "trailing-token-after-call");
  if (inlineBlock || options.opensBlock) diagnostic(diagnostics, `category「${category}」の呼び出しはブロックを開けません。`, inlineBlock ? tail : keywordSpan, "call-block-not-allowed", { category });
  const statement = callStatement(logicalText, category, keywordSpan, name, construction, constructionSpan, { start: open + 1, end: close }, false, diagnostics);
  if (category === "use") diagnostic(diagnostics, "use は予約済みですが、まだ実装されていません。", keywordSpan, "unsupported-use");
  return { statement, diagnostics };
};
