import { matchingDslDelimiter, scanCallArgs, scanDslNesting, type ScannedArg } from "./dslArgScanner";
import type { DslRecordField, DslSpan } from "./dslTypes";
import { isBareDslIdentifierChar } from "./dslTokens";
import { parseDslDeclaredValueType, type DslTypeDiagnostic } from "./dslTypeParser";

export type DslRecordDiagnostic = DslTypeDiagnostic;

export type DslRecordDefinitionStatement = {
  kind: "recordDefinition";
  exported: boolean;
  exportSpan: DslSpan | null;
  name: string;
  nameSpan: DslSpan | null;
  keywordSpan: DslSpan;
  fields: readonly DslRecordField[];
  payloadSpans: Record<string, DslSpan>;
  attrs: [];
  opensBlock: boolean;
  inlineBodySpan?: DslSpan;
};

export type DslRecordParseResult = {
  statement: DslRecordDefinitionStatement | null;
  diagnostics: DslRecordDiagnostic[];
};

const whitespace = /\s/;

const trimSpan = (source: string, start: number, end: number): DslSpan => {
  while (start < end && whitespace.test(source[start]!)) start += 1;
  while (end > start && whitespace.test(source[end - 1]!)) end -= 1;
  return { start, end };
};

const isBareIdentifier = (text: string) => text.length > 0 && [...text].every((character) => isBareDslIdentifierChar(character));

const topLevelEquals = (source: string, span: DslSpan): number => {
  const nesting = scanDslNesting(source, span);
  for (let index = span.start; index < span.end; index += 1) {
    if (source[index] === "=" && nesting.topLevelPositions.has(index)) return index;
  }
  return -1;
};

const fieldType = (
  source: string,
  typeSpan: DslSpan,
  diagnostics: DslRecordDiagnostic[]
): Pick<DslRecordField, "type" | "choiceOptionSpans"> => {
  const text = source.slice(typeSpan.start, typeSpan.end);
  const before = diagnostics.length;
  const parsed = parseDslDeclaredValueType(source, typeSpan, diagnostics);
  for (let index = before; index < diagnostics.length; index += 1) {
    if (diagnostics[index]?.code === "unknown-type") {
      diagnostics[index] = {
        ...diagnostics[index]!,
        code: "record-field-invalid-type",
        presentation: { key: "diagnostic.record-field-invalid-type", parameters: { type: text } }
      };
    }
  }
  return {
    type: parsed.valueType,
    choiceOptionSpans: parsed.choiceOptionSpans
  };
};

const fieldFromArg = (
  source: string,
  arg: ScannedArg,
  diagnostics: DslRecordDiagnostic[]
): DslRecordField | null => {
  if (arg.key === null || !arg.keySpan) {
    diagnostics.push({
      message: "record field は `名前: 型` の形式で指定してください。",
      span: arg.valueSpan,
      code: "record-field-invalid-shape"
    });
    return null;
  }
  if (arg.key.includes("@")) {
    diagnostics.push({ message: "宣言名に「@」は使えません。", span: arg.keySpan, code: "marked-identifier-not-allowed" });
  }
  if (arg.optionalSpan) {
    diagnostics.push({
      message: "optional record field は v1 では使用できません。",
      span: arg.optionalSpan,
      code: "record-field-optional-unsupported"
    });
  }

  const equals = topLevelEquals(source, arg.valueSpan);
  const typeSpan = trimSpan(source, arg.valueSpan.start, equals >= 0 ? equals : arg.valueSpan.end);
  const defaultSpan = equals < 0 ? null : trimSpan(source, equals + 1, arg.valueSpan.end);
  const defaultInitializer = defaultSpan && defaultSpan.start < defaultSpan.end
    ? { text: source.slice(defaultSpan.start, defaultSpan.end), span: defaultSpan }
    : undefined;
  if (equals >= 0 && !defaultInitializer) {
    diagnostics.push({
      message: "record field default の式が必要です。",
      span: { start: equals, end: equals + 1 },
      code: "record-field-missing-default"
    });
  }
  if (typeSpan.start === typeSpan.end) {
    diagnostics.push({
      message: "record field には immutable value 型注釈が必要です。",
      span: arg.valueSpan,
      code: "record-field-missing-type"
    });
    return {
      kind: "recordField",
      name: arg.key,
      nameSpan: arg.keySpan,
      type: null,
      typeSpan: null,
      choiceOptionSpans: []
    };
  }

  const parsedType = fieldType(source, typeSpan, diagnostics);
  return {
    kind: "recordField",
    name: arg.key,
    nameSpan: arg.keySpan,
    type: parsedType.type,
    typeSpan,
    choiceOptionSpans: parsedType.choiceOptionSpans,
    ...(defaultInitializer ? { defaultInitializer } : {})
  };
};

export const parseDslRecordDefinitionStatement = (
  logicalText: string, options: { opensBlock?: boolean } = {}
): DslRecordParseResult => {
  const diagnostics: DslRecordDiagnostic[] = [];
  const head = /^(export\s+)?record(?:\s|$)/.exec(logicalText);
  if (!head) {
    return { statement: null, diagnostics };
  }

  const keywordStart = head[1]?.length ?? 0;
  const keywordSpan: DslSpan = { start: keywordStart, end: keywordStart + "record".length };
  const afterKeyword = trimSpan(logicalText, keywordSpan.end, logicalText.length);
  const open = logicalText.indexOf("(", afterKeyword.start);
  const nameSpan = trimSpan(logicalText, afterKeyword.start, open >= 0 ? open : logicalText.length);
  const nameText = logicalText.slice(nameSpan.start, nameSpan.end);
  const name = isBareIdentifier(nameText) ? nameText : "";
  const validNameSpan = name ? nameSpan : null;
  if (name.includes("@")) {
    diagnostics.push({ message: "宣言名に「@」は使えません。", span: nameSpan, code: "marked-identifier-not-allowed" });
  }
  if (!name) {
    diagnostics.push({
      message: "record definition には裸の識別子名が必要です。",
      span: nameSpan.start < nameSpan.end ? nameSpan : keywordSpan,
      code: "record-invalid-name"
    });
  }

  if (open < 0) {
    diagnostics.push({
      message: "record definition には field list の「(」が必要です。",
      span: { start: logicalText.length, end: logicalText.length },
      code: "record-missing-field-list"
    });
  }
  const close = open >= 0 ? matchingDslDelimiter(logicalText, open) : -1;
  if (open >= 0 && close < 0) {
    diagnostics.push({
      message: "record field list の「(」が閉じられていません。",
      span: { start: open, end: open + 1 },
      code: "record-unclosed-field-list"
    });
  }
  let opensBlock = false;
  let inlineBodySpan: DslSpan | undefined;
  if (close >= 0) {
    const trailing = trimSpan(logicalText, close + 1, logicalText.length);
    if (logicalText.slice(trailing.start, trailing.end) === "{" ||
      options.opensBlock && trailing.start === trailing.end) {
      opensBlock = true;
    } else if (logicalText[trailing.start] === "{" && logicalText[trailing.end - 1] === "}") {
      inlineBodySpan = trimSpan(logicalText, trailing.start + 1, trailing.end - 1);
    } else if (trailing.start < trailing.end) {
      diagnostics.push({
        message: "record definition の field list の後に余分なトークンがあります。",
        span: trailing,
        code: "record-trailing-token"
      });
    }
  }

  const fieldsSpan: DslSpan = {
    start: open >= 0 ? open + 1 : logicalText.length,
    end: close >= 0 ? close : logicalText.length
  };
  const scanned = scanCallArgs(logicalText, fieldsSpan, { allowOptionalKeys: true });
  diagnostics.push(...scanned.errors.map((error) => ({ message: error.message, span: error.span, ...(error.code ? { code: error.code } : {}) })));
  const fields = scanned.args.flatMap((arg) => {
    const field = fieldFromArg(logicalText, arg, diagnostics);
    return field ? [field] : [];
  });
  const firstByName = new Map<string, DslRecordField>();
  for (const field of fields) {
    const first = firstByName.get(field.name);
    if (first) {
      diagnostics.push({
        message: `record field「${field.name}」が重複しています。`,
        span: field.nameSpan,
        code: "record-field-duplicate",
        presentation: { key: "diagnostic.record-field-duplicate", parameters: { name: field.name } }
      });
    } else {
      firstByName.set(field.name, field);
    }
  }

  return {
    statement: {
      kind: "recordDefinition",
      exported: !!head[1],
      exportSpan: head[1] ? { start: 0, end: "export".length } : null,
      name,
      nameSpan: validNameSpan,
      keywordSpan,
      fields,
      payloadSpans: {
        ...(validNameSpan ? { name: validNameSpan } : {}),
        ...(open >= 0 && close >= 0 ? { fields: fieldsSpan } : {})
      },
      attrs: [],
      opensBlock,
      ...(inlineBodySpan ? { inlineBodySpan } : {})
    },
    diagnostics
  };
};
