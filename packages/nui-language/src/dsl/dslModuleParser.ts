import { calculationOnlyInstanceHead } from "./dslStatementKeywords";
import { scanCallArgs, type ScannedArg } from "./dslArgScanner";
import { parseNameWithModifiers, topLevelWordIndex } from "./dslCallParser";
import { parseDslDeclaredValueType } from "./dslTypeParser";
import type {
  DslAttribute,
  DslDiagnosticPresentation,
  DslModuleArgument,
  DslModuleInstanceOption,
  DslModuleParameter,
  DslSpan
} from "./dslTypes";
import { unquoteDslString } from "./dslTokens";
import { parseDslSourceReference, readDslReferencePathSegments } from "./dslReferenceTokens";
import { dslRequiredValueTypeOf, isDslGeometryValueType, nominalRecordTypeOfDslValueType, scalarTypeOfDslValueType } from "./dslValueTypes";
import { IDENTIFIER_PATTERN } from "../scalars/literalScanner";
import { getBuiltinConstantDefinition } from "../scalars/builtinConstants";

export type DslModuleDiagnostic = { message: string; span: DslSpan; code?: string; presentation?: DslDiagnosticPresentation };

type DslModuleStatementCommon = {
  name: string;
  nameSpan: DslSpan | null;
  keywordSpan: DslSpan;
  opensBlock: boolean;
  payloadSpans: Record<string, DslSpan>;
  attrs: DslAttribute[];
  layerReference?: string;
  layerReferenceSpan?: DslSpan;
};

export type DslModuleParsedStatement =
  | (DslModuleStatementCommon & {
      kind: "moduleDefinition";
      parameters: readonly DslModuleParameter[];
      exported?: boolean;
      exportSpan?: DslSpan | null;
    })
  | (DslModuleStatementCommon & {
      kind: "moduleInstance";
      calculationOnly?: true;
      modifierNames: readonly string[];
      modifierNameSpans: readonly DslSpan[];
      moduleName: string;
      moduleNameSpan: DslSpan | null;
      options: readonly DslModuleInstanceOption[];
      arguments: readonly DslModuleArgument[];
    });

export type DslModuleParseResult = {
  statement: DslModuleParsedStatement | null;
  diagnostics: DslModuleDiagnostic[];
};

export type ParseDslModuleOptions = {
  opensBlock?: boolean;
};

const identifier = /^[A-Za-z_][A-Za-z0-9_]*/;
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

const topLevelIndex = (source: string, target: string, from: number, to = source.length) => {
  let quote: string | null = null;
  let parenDepth = 0;
  let bracketDepth = 0;
  for (let index = from; index < to; index += 1) {
    const character = source[index];
    if (quote) {
      if (character === quote && !escaped(source, index)) quote = null;
      continue;
    }
    if ((character === "\"" || character === "'") && !escaped(source, index)) {
      quote = character;
    } else if (character === "(") {
      if (parenDepth === 0 && bracketDepth === 0 && target === "(") return index;
      parenDepth += 1;
    } else if (character === ")") {
      parenDepth = Math.max(0, parenDepth - 1);
    } else if (character === "[") {
      bracketDepth += 1;
    } else if (character === "]") {
      bracketDepth = Math.max(0, bracketDepth - 1);
    } else if (character === target && parenDepth === 0 && bracketDepth === 0) {
      return index;
    }
  }
  return -1;
};

const matchingClose = (source: string, open: number, to: number) => {
  let quote: string | null = null;
  let parenDepth = 0;
  let bracketDepth = 0;
  for (let index = open; index < to; index += 1) {
    const character = source[index];
    if (quote) {
      if (character === quote && !escaped(source, index)) quote = null;
      continue;
    }
    if ((character === "\"" || character === "'") && !escaped(source, index)) {
      quote = character;
    } else if (character === "(") {
      parenDepth += 1;
    } else if (character === ")") {
      parenDepth = Math.max(0, parenDepth - 1);
      if (parenDepth === 0 && bracketDepth === 0) return index;
    } else if (character === "[") {
      bracketDepth += 1;
    } else if (character === "]") {
      bracketDepth = Math.max(0, bracketDepth - 1);
    }
  }
  return -1;
};

const parseName = (source: string, span: DslSpan): { name: string; nameSpan: DslSpan | null } =>
  span.start === span.end
    ? { name: "", nameSpan: null }
    : { name: unquoteDslString(source.slice(span.start, span.end)), nameSpan: span };

const diagnostic = (
  diagnostics: DslModuleDiagnostic[],
  message: string,
  span: DslSpan,
  code: string,
  parameters?: Readonly<Record<string, string | number | boolean>>
) => {
  diagnostics.push({
    message,
    span,
    code,
    presentation: {
      key: `diagnostic.${code}`,
      ...(parameters ? { parameters } : {})
    }
  });
};

const moduleParameterType = (
  source: string,
  typeSpan: DslSpan,
  diagnostics: DslModuleDiagnostic[]
): Pick<DslModuleParameter, "type" | "valueType" | "recordTypeReference" | "instanceViewReference" | "choiceOptionSpans"> => {
  const text = source.slice(typeSpan.start, typeSpan.end);
  const instanceViewPrefix = /^instance\s+/u.exec(text);
  if (instanceViewPrefix) {
    const nameSpan = trimSpan(source, typeSpan.start + instanceViewPrefix[0].length, typeSpan.end);
    const path = readDslReferencePathSegments(source, nameSpan.start, nameSpan.end);
    if (path.kind !== "valid" || path.end !== nameSpan.end) {
      diagnostic(diagnostics, "instance 型には Module 定義名が必要です。", typeSpan, "module-instance-view-invalid-type");
      return { type: null, valueType: null, recordTypeReference: null, choiceOptionSpans: [] };
    }
    return {
      type: null, valueType: null, recordTypeReference: null, choiceOptionSpans: [],
      instanceViewReference: { name: source.slice(nameSpan.start, nameSpan.end), nameSpan }
    };
  }
  if (text === "point" || text === "line" || text === "path") {
    return { type: { kind: text }, valueType: { kind: text }, recordTypeReference: null, choiceOptionSpans: [] };
  }
  const parsedDiagnostics: DslModuleDiagnostic[] = [];
  const parsed = parseDslDeclaredValueType(source, typeSpan, parsedDiagnostics);
  diagnostics.push(...parsedDiagnostics);
  const requiredValueType = dslRequiredValueTypeOf(parsed.valueType);
  const geometryType = isDslGeometryValueType(requiredValueType) ? requiredValueType : null;
  return {
    type: geometryType ?? scalarTypeOfDslValueType(requiredValueType),
    valueType: parsed.valueType,
    recordTypeReference: nominalRecordTypeOfDslValueType(requiredValueType),
    choiceOptionSpans: parsed.choiceOptionSpans
  };
};

const parameterFromArg = (source: string, arg: ScannedArg, diagnostics: DslModuleDiagnostic[]): DslModuleParameter => {
  const name = arg.key === null
    ? { name: "", nameSpan: null }
    : { name: arg.key, nameSpan: arg.keySpan };
  if (arg.key === null) {
    diagnostic(diagnostics, "module parameter は `名前: 型` の形式で指定してください。", arg.valueSpan, "module-parameter-invalid-shape");
  } else if (arg.keySpan && arg.key.includes("@")) {
    diagnostic(diagnostics, "宣言名に「@」は使えません。", arg.keySpan, "marked-identifier-not-allowed");
  } else if (arg.keySpan && getBuiltinConstantDefinition(arg.key)) {
    diagnostic(diagnostics, `組み込み定数「${arg.key}」は宣言名に使えません。`, arg.keySpan,
      "reserved-builtin-constant-name", { name: arg.key });
  }

  const equals = topLevelIndex(source, "=", arg.valueSpan.start, arg.valueSpan.end);
  const typeSpan = trimSpan(source, arg.valueSpan.start, equals >= 0 ? equals : arg.valueSpan.end);
  const defaultSpan = equals >= 0
    ? trimSpan(source, equals + 1, arg.valueSpan.end)
    : null;
  if (arg.key !== null && typeSpan.start === typeSpan.end) {
    diagnostic(diagnostics, "module parameter には型注釈が必要です。", arg.valueSpan, "module-parameter-missing-type");
  }
  if (defaultSpan && defaultSpan.start === defaultSpan.end) {
    diagnostic(diagnostics, "module parameter の default には `=` の後に値が必要です。", defaultSpan, "module-parameter-missing-default");
  }
  const parsedType = typeSpan.start === typeSpan.end
    ? { type: null, valueType: null, recordTypeReference: null, choiceOptionSpans: [] as DslSpan[] }
    : moduleParameterType(source, typeSpan, diagnostics);
  if ("instanceViewReference" in parsedType && parsedType.instanceViewReference && defaultSpan) {
    diagnostic(diagnostics, "instance 型の引数に default は指定できません。", defaultSpan, "module-instance-view-default");
  }
  return {
    kind: "moduleParameter",
    ...name,
    type: parsedType.type,
    valueType: parsedType.valueType,
    recordTypeReference: parsedType.recordTypeReference,
    ...("instanceViewReference" in parsedType && parsedType.instanceViewReference
      ? { instanceViewReference: parsedType.instanceViewReference } : {}),
    typeSpan: typeSpan.start === typeSpan.end ? null : typeSpan,
    choiceOptionSpans: parsedType.choiceOptionSpans,
    defaultValue: defaultSpan ? source.slice(defaultSpan.start, defaultSpan.end) : null,
    defaultSpan
  };
};

const shorthandArgumentLabel = (arg: ScannedArg): { label: string; labelSpan: DslSpan } | null => {
  if (arg.key !== null) return null;
  const parsed = parseDslSourceReference(arg.value);
  if (parsed.kind !== "valid") return null;
  const { reference } = parsed;
  const name = reference.path.segments[0];
  if (
    reference.path.absolute ||
    reference.path.segments.length !== 1 ||
    reference.occurrenceIndex !== null ||
    reference.property !== null ||
    !name ||
    IDENTIFIER_PATTERN.exec(name)?.[0] !== name
  ) return null;
  return {
    label: name,
    labelSpan: {
      start: arg.valueSpan.start + reference.pathRange.start,
      end: arg.valueSpan.start + reference.pathRange.end
    }
  };
};

const argumentFromArg = (arg: ScannedArg, diagnostics: DslModuleDiagnostic[]): DslModuleArgument => {
  const shorthand = shorthandArgumentLabel(arg);
  if (arg.key === null && shorthand === null) {
    diagnostic(diagnostics, "module argument は名前付き引数で指定してください。単純な `name` shorthand も使用できます。", arg.valueSpan, "module-argument-not-named");
  }
  return {
    kind: "moduleArgument",
    label: arg.key ?? shorthand?.label ?? null,
    labelSpan: arg.keySpan ?? shorthand?.labelSpan ?? null,
    value: arg.value,
    valueSpan: arg.valueSpan,
    ...(arg.rawValueSpan ? { rawValueSpan: arg.rawValueSpan } : {})
  };
};

/** Shorthand gives the synthesized label and its value the same authored token. */
export const isModuleShorthandArgument = (argument: DslModuleArgument): boolean =>
  argument.label !== null && argument.labelSpan?.start === argument.valueSpan.start &&
  argument.labelSpan.end === argument.valueSpan.end;

const instanceOptionFromArg = (
  arg: ScannedArg,
  diagnostics: DslModuleDiagnostic[],
  seen: Set<string>
): DslModuleInstanceOption => {
  const name = arg.key ?? "";
  if (arg.key === null) {
    diagnostic(diagnostics, "module instance option は名前付き引数で指定してください。", arg.valueSpan, "module-instance-option-not-named");
  } else if (arg.key !== "enabled" && arg.key !== "visible") {
    diagnostic(
      diagnostics,
      `module instance option「${arg.key}」はありません。使用できるoption: enabled, visible。`,
      arg.keySpan!,
      "module-instance-unknown-option",
      { option: arg.key, candidates: "enabled, visible" }
    );
  } else if (seen.has(arg.key)) {
    diagnostic(diagnostics, `引数「${arg.key}」が重複しています。`, arg.keySpan!, "module-instance-duplicate-option", { option: arg.key });
  } else {
    seen.add(arg.key);
    const literal = unquoteDslString(arg.value).toLowerCase();
    if (arg.valueSpan.start !== arg.valueSpan.end && literal !== "true" && literal !== "false" && !literal.startsWith("@")) {
      diagnostic(
        diagnostics,
        `${arg.key} は true/false または共有 boolean 参照で指定してください。`,
        arg.valueSpan,
        "invalid-module-instance-gate",
        { option: arg.key }
      );
    }
  }
  return {
    kind: "moduleInstanceOption",
    name,
    nameSpan: arg.keySpan,
    value: arg.value,
    valueSpan: arg.valueSpan,
    ...(arg.rawValueSpan ? { rawValueSpan: arg.rawValueSpan } : {})
  };
};

const parseList = <T>(
  source: string,
  span: DslSpan,
  map: (arg: ScannedArg, diagnostics: DslModuleDiagnostic[]) => T,
  options: { allowOptionalKeys?: boolean } = {}
): { values: T[]; diagnostics: DslModuleDiagnostic[] } => {
  const scanned = scanCallArgs(source, span, options);
  const diagnostics = scanned.errors.map((error) => ({
    message: error.message,
    span: error.span,
    ...(error.code ? { code: error.code } : {}),
    ...(error.presentation ? { presentation: error.presentation } : {})
  }));
  const values = scanned.args.map((arg) => map(arg, diagnostics));
  return { values, diagnostics };
};

const definition = (logicalText: string, options: ParseDslModuleOptions): DslModuleParseResult => {
  const diagnostics: DslModuleDiagnostic[] = [];
  const keywordSpan = { start: 0, end: "module".length };
  const afterKeyword = trimSpan(logicalText, keywordSpan.end, logicalText.length);
  const brace = topLevelIndex(logicalText, "{", afterKeyword.start);
  const headerEnd = brace >= 0 ? brace : logicalText.length;
  const inlineBlock = brace >= 0 && trimSpan(logicalText, brace + 1, logicalText.length).start === logicalText.length;
  if (brace >= 0 && !inlineBlock) diagnostic(diagnostics, "「{」の後に余分なトークンがあります。", trimSpan(logicalText, brace + 1, logicalText.length), "module-trailing-token-after-block");
  const open = topLevelIndex(logicalText, "(", afterKeyword.start, headerEnd);
  const nameSpan = trimSpan(logicalText, afterKeyword.start, open >= 0 ? open : headerEnd);
  const name = parseName(logicalText, nameSpan);
  const rawName = nameSpan.start < nameSpan.end ? logicalText.slice(nameSpan.start, nameSpan.end) : "";
  const firstNameWhitespace = rawName.search(/\s/);
  const missingInstanceEquals = firstNameWhitespace >= 0 && !/^['"]/.test(rawName);
  if (!name.nameSpan) diagnostic(diagnostics, "module definition には名前が必要です。", keywordSpan, "module-definition-missing-name");
  if (missingInstanceEquals) {
    diagnostic(
      diagnostics,
      "module instance には「=」が必要です。",
      trimSpan(logicalText, nameSpan.start + firstNameWhitespace + 1, nameSpan.end),
      "missing-module-instance-equals"
    );
  }
  if (open < 0) {
    diagnostic(diagnostics, "module definition には parameter list の「(」が必要です。", { start: headerEnd, end: headerEnd }, "module-definition-missing-parameter-list");
  }
  const close = open >= 0 ? matchingClose(logicalText, open, headerEnd) : -1;
  if (open >= 0 && close < 0) diagnostic(diagnostics, "module parameter list の「(」が閉じられていません。", { start: open, end: open + 1 }, "module-parameter-list-unclosed");
  const parameterSpan = {
    start: open >= 0 ? open + 1 : headerEnd,
    end: close >= 0 ? close : headerEnd
  };
  const parsed = parseList(
    logicalText,
    parameterSpan,
    (arg, listDiagnostics) => parameterFromArg(logicalText, arg, listDiagnostics),
    {}
  );
  diagnostics.push(...parsed.diagnostics);
  const opensBlock = Boolean(options.opensBlock || inlineBlock);
  if (!opensBlock) diagnostic(diagnostics, "module definition にはブロックが必要です。", keywordSpan, "module-definition-missing-block");
  return {
    statement: {
      kind: "moduleDefinition",
      ...name,
      keywordSpan,
      opensBlock,
      payloadSpans: {
        ...(name.nameSpan ? { name: name.nameSpan } : {}),
        ...(open >= 0 && close >= 0 ? { parameters: parameterSpan } : {})
      },
      attrs: [],
      parameters: parsed.values as DslModuleParameter[]
    },
    diagnostics
  };
};

const instance = (logicalText: string, keyword: string, calculationOnly = false): DslModuleParseResult => {
  const diagnostics: DslModuleDiagnostic[] = [];
  const keywordSpan = { start: 0, end: keyword.length };
  const afterKeyword = trimSpan(logicalText, keywordSpan.end, logicalText.length);
  const equals = topLevelIndex(logicalText, "=", afterKeyword.start);
  const headerEnd = equals >= 0 ? equals : logicalText.length;
  const optionOpen = topLevelIndex(logicalText, "(", afterKeyword.start, headerEnd);
  const optionClose = optionOpen >= 0 ? matchingClose(logicalText, optionOpen, headerEnd) : -1;
  const open = equals >= 0 ? topLevelIndex(logicalText, "(", equals + 1) : -1;
  const layerFromHeader = (span: DslSpan) => {
    const index = topLevelWordIndex(logicalText, "in", span.start, span.end);
    if (index > span.start) {
      return { nameSpan: trimSpan(logicalText, span.start, index), clauseSpan: trimSpan(logicalText, index, span.end) };
    }
    return { nameSpan: trimSpan(logicalText, span.start, span.end), clauseSpan: null };
  };
  const parseLayerClause = (clauseSpan: DslSpan): { layerReference?: string; layerReferenceSpan?: DslSpan } => {
    const clause = trimSpan(logicalText, clauseSpan.start, clauseSpan.end);
    if (!/^in(?=\s|$)/.test(logicalText.slice(clause.start, clause.end))) {
      diagnostic(diagnostics, "レイヤー所属は `in layer` の形式で指定してください。", clause, "layer-membership-invalid-clause");
      return {};
    }
    const referenceSpan = trimSpan(logicalText, clause.start + 2, clause.end);
    if (referenceSpan.start === referenceSpan.end) {
      diagnostic(diagnostics, "`in` の後にレイヤー参照が必要です。", clause, "layer-membership-reference-required");
      return {};
    }
    const parsed = parseDslSourceReference(logicalText.slice(referenceSpan.start, referenceSpan.end));
    if (parsed.kind !== "valid" || parsed.reference.path.absolute || parsed.reference.path.segments.length !== 1 ||
        parsed.reference.occurrenceIndex !== null || parsed.reference.property !== null) {
      diagnostic(diagnostics, "レイヤー所属には単一のレイヤー名が必要です。", referenceSpan, "layer-membership-invalid-reference");
      return {};
    }
    return { layerReference: parsed.reference.path.segments[0], layerReferenceSpan: referenceSpan };
  };

  const beforeOptions = trimSpan(logicalText, afterKeyword.start, optionOpen >= 0 ? optionOpen : headerEnd);
  const parsedNameAndLayer = layerFromHeader(beforeOptions);
  const instanceName = parseNameWithModifiers(logicalText, parsedNameAndLayer.nameSpan, diagnostics);
  let layerReference: string | undefined;
  let layerReferenceSpan: DslSpan | undefined;
  if (parsedNameAndLayer.clauseSpan) {
    const parsedLayer = parseLayerClause(parsedNameAndLayer.clauseSpan);
    layerReference = parsedLayer.layerReference;
    layerReferenceSpan = parsedLayer.layerReferenceSpan;
  }
  if (optionClose >= 0 && optionClose + 1 < headerEnd) {
    const afterOptions = trimSpan(logicalText, optionClose + 1, headerEnd);
    if (afterOptions.start < afterOptions.end) {
      const parsedLayer = parseLayerClause(afterOptions);
      layerReference = parsedLayer.layerReference;
      layerReferenceSpan = parsedLayer.layerReferenceSpan;
    }
  }
  if (!instanceName.nameSpan) diagnostic(diagnostics, "module instance にはインスタンス名が必要です。", keywordSpan, "module-instance-missing-name");
  if (equals < 0) diagnostic(diagnostics, "module instance には「=」が必要です。", keywordSpan, "missing-module-instance-equals");

  const calleeStart = equals >= 0 ? equals + 1 : afterKeyword.end;
  const calleeSpan = trimSpan(logicalText, calleeStart, open >= 0 ? open : logicalText.length);
  const moduleNameSpan = calleeSpan.start < calleeSpan.end ? calleeSpan : null;
  let moduleName = logicalText.slice(calleeSpan.start, calleeSpan.end);
  if (!moduleNameSpan) {
    diagnostic(diagnostics, "module instance には呼び出すmodule名が必要です。", { start: calleeStart, end: calleeStart }, "module-instance-missing-callee");
  } else if (/['"]/.test(moduleName)) {
    const path = readDslReferencePathSegments(logicalText, calleeSpan.start, calleeSpan.end);
    const quotedSegment = path.kind === "valid"
      ? path.segments.find(({ start }) => logicalText[start] === '"' || logicalText[start] === "'")
      : undefined;
    const { start, end } = quotedSegment ?? calleeSpan;
    diagnostic(diagnostics, "module の呼び出し名に引用符は使えません。", { start, end }, "quoted-identifier-not-allowed");
    moduleName = "";
  }
  if (open < 0) diagnostic(diagnostics, "module instance には argument list の「(」が必要です。", { start: logicalText.length, end: logicalText.length }, "module-instance-missing-argument-list");
  const close = open >= 0 ? matchingClose(logicalText, open, logicalText.length) : -1;
  if (open >= 0 && close < 0) diagnostic(diagnostics, "module argument list の「(」が閉じられていません。", { start: open, end: open + 1 }, "module-argument-list-unclosed");
  if (close >= 0) {
    const tail = trimSpan(logicalText, close + 1, logicalText.length);
    if (tail.start < tail.end) diagnostic(diagnostics, "module instance の「)」の後に余分なトークンがあります。", tail, "module-instance-trailing-token");
  }
  const argumentSpan = { start: open >= 0 ? open + 1 : logicalText.length, end: close >= 0 ? close : logicalText.length };
  const parsed = parseList(logicalText, argumentSpan, argumentFromArg);
  diagnostics.push(...parsed.diagnostics);
  const optionSpan = {
    start: optionOpen >= 0 ? optionOpen + 1 : logicalText.length,
    end: optionClose >= 0 ? optionClose : logicalText.length
  };
  const seenOptions = new Set<string>();
  const parsedOptions = optionOpen >= 0 && optionClose >= 0
    ? parseList(
        logicalText,
        optionSpan,
        (arg, listDiagnostics) => instanceOptionFromArg(arg, listDiagnostics, seenOptions)
      )
    : { values: [] as Array<DslModuleInstanceOption>, diagnostics: [] as DslModuleDiagnostic[] };
  diagnostics.push(...parsedOptions.diagnostics);
  return {
    statement: {
      kind: "moduleInstance",
      ...(calculationOnly ? { calculationOnly: true as const } : {}),
      ...instanceName,
      keywordSpan,
      opensBlock: false,
      payloadSpans: {
        ...(instanceName.nameSpan ? { name: instanceName.nameSpan } : {}),
        ...(moduleNameSpan ? { moduleName: moduleNameSpan } : {}),
        ...(layerReferenceSpan ? { layerReference: layerReferenceSpan } : {}),
        ...(optionOpen >= 0 && optionClose >= 0 ? { options: optionSpan } : {}),
        ...(open >= 0 && close >= 0 ? { arguments: argumentSpan } : {})
      },
      attrs: [],
      ...(layerReference !== undefined ? { layerReference } : {}),
      ...(layerReferenceSpan ? { layerReferenceSpan } : {}),
      moduleName,
      moduleNameSpan,
      options: parsedOptions.values,
      arguments: parsed.values
    },
    diagnostics
  };
};

export const parseDslModuleStatement = (
  logicalText: string,
  options: ParseDslModuleOptions = {}
): DslModuleParseResult => {
  const keyword = logicalText.match(identifier)?.[0];
  if (keyword === "instance") return instance(logicalText, keyword);
  const calculationOnlyKeyword = logicalText.match(calculationOnlyInstanceHead)?.[0];
  if (calculationOnlyKeyword) return instance(logicalText, calculationOnlyKeyword, true);
  if (keyword !== "module") return { statement: null, diagnostics: [] };
  return definition(logicalText, options);
};
