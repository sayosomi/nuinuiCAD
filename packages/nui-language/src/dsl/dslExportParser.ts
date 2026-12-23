import { parseDslRecordDefinitionStatement, type DslRecordParseResult } from "./dslRecordParser";
import type { DslCallParseResult, DslCallStatement, ParseDslCallOptions } from "./dslCallParser";
import { parseDslCallStatement } from "./dslCallParser";
import { isGeometryDeclarationCategory } from "./dslConstructions";
import {
  parseDslTypedDeclarationStatement,
  type DslDeclarationParseResult,
  type DslTypedDeclarationStatement
} from "./dslDeclarationParser";
import {
  parseDslModuleStatement,
  type DslModuleParseResult,
  type DslModuleParsedStatement
} from "./dslModuleParser";
import type { DslDiagnosticPresentation, DslModuleExportEntry, DslSpan } from "./dslTypes";
import { readDslReferencePathSegments, parseDslSourceReference, parseDslAuthoredConstructionInputReference, parseDslAuthoredGeometryOperandReference } from "./dslReferenceTokens";
import { splitDslTopLevelSpans, trimDslSpan } from "./dslParameterSpanScanner";
import { IDENTIFIER_PATTERN } from "../scalars/literalScanner";

export type DslExportedGeometryParseResult = {
  exportSpan: DslSpan;
  call: DslCallParseResult;
};

export type DslExportDiagnostic = {
  message: string;
  span: DslSpan;
  code?: string;
  presentation?: DslDiagnosticPresentation;
};

export type DslExportParseResult = {
  exportSpan: DslSpan;
  kind: "geometry" | "typedDeclaration" | "module" | "record" | null;
  call: DslCallParseResult | null;
  declaration: DslDeclarationParseResult | null;
  module: DslModuleParseResult | null;
  record?: DslRecordParseResult;
  diagnostics: DslExportDiagnostic[];
};

const identifier = /^[A-Za-z_][A-Za-z0-9_]*/;
const whitespace = /\s/;

const trimSpan = (source: string, start: number, end: number): DslSpan => {
  while (start < end && whitespace.test(source[start])) start += 1;
  while (end > start && whitespace.test(source[end - 1])) end -= 1;
  return { start, end };
};

const shiftedSpan = (span: DslSpan | null, offset: number): DslSpan | null =>
  span ? { start: span.start + offset, end: span.end + offset } : null;

const shiftedDeclaration = (
  statement: DslTypedDeclarationStatement,
  offset: number,
  exportSpan: DslSpan
): DslTypedDeclarationStatement => ({
  ...statement,
  keywordSpan: { start: statement.keywordSpan.start + offset, end: statement.keywordSpan.end + offset },
  nameSpan: shiftedSpan(statement.nameSpan, offset),
  ...(statement.layerReferenceSpan ? {
    layerReferenceSpan: { start: statement.layerReferenceSpan.start + offset, end: statement.layerReferenceSpan.end + offset }
  } : {}),
  ...(statement.modifierNameSpans ? {
    modifierNameSpans: statement.modifierNameSpans.map(span => ({ start: span.start + offset, end: span.end + offset }))
  } : {}),
  choiceOptionSpans: statement.choiceOptionSpans.map((span) => ({ start: span.start + offset, end: span.end + offset })),
  payloadSpans: Object.fromEntries(
    Object.entries(statement.payloadSpans).map(([key, span]) => [key, { start: span.start + offset, end: span.end + offset }])
  ),
  exported: true,
  exportSpan
});

const shiftedDeclarationResult = (
  result: DslDeclarationParseResult,
  offset: number,
  exportSpan: DslSpan
): DslDeclarationParseResult => ({
  statement: result.statement ? shiftedDeclaration(result.statement, offset, exportSpan) : null,
  diagnostics: result.diagnostics.map((item) => ({
    ...item,
    span: { start: item.span.start + offset, end: item.span.end + offset }
  }))
});

const shiftCallStatement = (statement: DslCallStatement, offset: number): DslCallStatement => ({
  ...statement,
  keywordSpan: { start: statement.keywordSpan.start + offset, end: statement.keywordSpan.end + offset },
  nameSpan: shiftedSpan(statement.nameSpan, offset),
  constructionSpan: shiftedSpan(statement.constructionSpan, offset),
  args: statement.args.map((arg) => ({
    ...arg,
    keySpan: shiftedSpan(arg.keySpan, offset),
    valueSpan: { start: arg.valueSpan.start + offset, end: arg.valueSpan.end + offset },
    ...(arg.rawValueSpan ? { rawValueSpan: { start: arg.rawValueSpan.start + offset, end: arg.rawValueSpan.end + offset } } : {})
  })),
  attrs: statement.attrs.map((attr) => ({
    ...attr,
    keyStart: attr.keyStart + offset,
    valueStart: attr.valueStart + offset,
    valueEnd: attr.valueEnd + offset,
    ...(attr.rawValueSpan ? { rawValueSpan: { start: attr.rawValueSpan.start + offset, end: attr.rawValueSpan.end + offset } } : {})
  })),
  payloadSpans: Object.fromEntries(Object.entries(statement.payloadSpans).map(([key, span]) => [key, { start: span.start + offset, end: span.end + offset }]))
});

const shiftedModuleStatement = (
  statement: DslModuleParsedStatement,
  offset: number,
  exportSpan: DslSpan
): DslModuleParsedStatement => ({
  ...statement,
  keywordSpan: { start: statement.keywordSpan.start + offset, end: statement.keywordSpan.end + offset },
  nameSpan: shiftedSpan(statement.nameSpan, offset),
  payloadSpans: Object.fromEntries(
    Object.entries(statement.payloadSpans).map(([key, span]) => [key, { start: span.start + offset, end: span.end + offset }])
  ),
  ...(statement.kind === "moduleDefinition"
    ? {
        exported: true,
        exportSpan,
        parameters: statement.parameters.map((parameter) => ({
          ...parameter,
          nameSpan: shiftedSpan(parameter.nameSpan, offset),
          typeSpan: shiftedSpan(parameter.typeSpan, offset),
          ...(parameter.instanceViewReference ? {
            instanceViewReference: {
              ...parameter.instanceViewReference,
              nameSpan: shiftedSpan(parameter.instanceViewReference.nameSpan, offset)!
            }
          } : {}),
          defaultSpan: shiftedSpan(parameter.defaultSpan, offset),
          choiceOptionSpans: parameter.choiceOptionSpans.map((span) => ({ start: span.start + offset, end: span.end + offset }))
        }))
      }
    : {})
});

const shiftedModuleResult = (
  result: DslModuleParseResult,
  offset: number,
  exportSpan: DslSpan
): DslModuleParseResult => ({
  statement: result.statement ? shiftedModuleStatement(result.statement, offset, exportSpan) : null,
  diagnostics: result.diagnostics.map((item) => ({
    ...item,
    span: { start: item.span.start + offset, end: item.span.end + offset }
  }))
});

export const parseDslExportedGeometryStatement = (
  logicalText: string,
  options: ParseDslCallOptions = {}
): DslExportedGeometryParseResult => {
  const parsed = parseDslExportStatement(logicalText, options);
  if (parsed.kind === "geometry" && parsed.call) return { exportSpan: parsed.exportSpan, call: parsed.call };
  return {
    exportSpan: parsed.exportSpan,
    call: {
      statement: null,
      diagnostics: parsed.diagnostics.map((item) => ({
        ...item,
        message: "export の後には geometry declaration が必要です。"
      }))
    }
  };
};

/**
 * Parse the existing `export` surface for both declaration families that may
 * carry the modifier. The returned geometry/declaration parser result remains
 * the source of truth for each family; this function only owns the modifier
 * prefix && source-span shift.
 */
export const parseDslExportStatement = (
  logicalText: string,
  options: ParseDslCallOptions = {}
): DslExportParseResult => {
  const exportSpan = { start: 0, end: "export".length };
  const afterExport = trimSpan(logicalText, exportSpan.end, logicalText.length);
  const category = logicalText.slice(afterExport.start).match(identifier)?.[0] ?? "";
  if (isGeometryDeclarationCategory(category)) {
    const parsed = parseDslCallStatement(logicalText.slice(afterExport.start), { ...options, requireStyleName: true });
    return {
      exportSpan,
      kind: "geometry",
      call: {
        statement: parsed.statement ? shiftCallStatement(parsed.statement, afterExport.start) : null,
        diagnostics: parsed.diagnostics.map((item) => ({
          ...item,
          span: { start: item.span.start + afterExport.start, end: item.span.end + afterExport.start }
        }))
      },
      declaration: null,
      module: null,
      diagnostics: []
    };
  }
  if (category === "const") {
    return {
      exportSpan,
      kind: "typedDeclaration",
      call: null,
      declaration: shiftedDeclarationResult(
        parseDslTypedDeclarationStatement(logicalText.slice(afterExport.start)),
        afterExport.start,
        exportSpan
      ),
      module: null,
      diagnostics: []
    };
  }
  if (category === "record") {
    return { exportSpan, kind: "record", call: null, declaration: null, module: null,
      record: parseDslRecordDefinitionStatement(logicalText), diagnostics: [] };
  }
  if (category === "module") {
    return {
      exportSpan,
      kind: "module",
      call: null,
      declaration: null,
      module: shiftedModuleResult(
        parseDslModuleStatement(logicalText.slice(afterExport.start), { opensBlock: options.opensBlock }),
        afterExport.start,
        exportSpan
      ),
      diagnostics: []
    };
  }
  return {
    exportSpan,
    kind: null,
    call: null,
    declaration: null,
    module: null,
    diagnostics: [{
      message: "export の後には geometry または typed scalar declaration が必要です。",
      span: afterExport,
      code: "invalid-export-statement",
      presentation: { key: "diagnostic.invalid-export-statement" }
    }]
  };
};

export type DslModuleExportBlockParseResult = {
  entries: readonly DslModuleExportEntry[];
  diagnostics: readonly (DslExportDiagnostic & { firstNameSpan?: DslSpan })[];
};

/** Public name and namespace jointly select a slot, never its backing target. */
export const moduleExportNameKey = (name: string, layer: boolean): string =>
  (layer ? "layer:" : "ordinary:") + name;

const layerKeywordAt = (text: string, start: number, end: number): DslSpan | undefined => {
  const keywordEnd = start + "layer".length;
  return keywordEnd < end && text.slice(start, keywordEnd) === "layer" && whitespace.test(text[keywordEnd]!)
    ? { start, end: keywordEnd } : undefined;
};

/** Physical entry boundaries shared by the closed parser and live authoring.
 * These spans alone do not authorize publishing an export or its declaration. */
const moduleExportEntrySpans = (logicalText: string, content: DslSpan): DslSpan[] => {
  const commaSpans = splitDslTopLevelSpans(logicalText, content, ",");
  return commaSpans.flatMap(span => {
    if (!/^const\s/.test(logicalText.slice(span.start, span.end))) return [span];
    const lines = splitDslTopLevelSpans(logicalText, span, "\n").filter(piece => piece.start < piece.end);
    const result: DslSpan[] = [];
    let start = span.start;
    for (const next of lines.slice(1)) {
      const raw = logicalText.slice(start, next.start);
      // Other entries continue to require commas. Physical newlines are
      // separators only after a direct declaration and before an entry.
      if (!/^const\s/.test(raw) ||
          !/^(?:const\s|(?:layer\s+)?[\p{L}_][\p{L}\p{N}_]*\s*(?:\?:|:(?!:)|$))/u.test(logicalText.slice(next.start, next.end))) continue;
      const preceding = trimDslSpan(logicalText, { start, end: next.start });
      const declaration = parseDslTypedDeclarationStatement(logicalText.slice(preceding.start, preceding.end));
      if (!declaration.statement?.initializer || declaration.diagnostics.length) continue;
      result.push(preceding);
      start = next.start;
    }
    result.push({ start, end: span.end });
    return result;
  });
};

/** Tolerant, non-semantic slice for the active direct const in a proven export
 * envelope, even when an incomplete selector prevents canonical projection. */
export const directModuleExportConstAuthoringSpanAt = (logicalText: string, cursor: number): DslSpan | undefined => {
  const header = /^export\s*\{/.exec(logicalText);
  if (!header) return undefined;
  const end = logicalText.trimEnd().length;
  const contentEnd = logicalText[end - 1] === "}" ? end - 1 : end;
  return moduleExportEntrySpans(logicalText, { start: header[0].length, end: contentEnd }).find(span =>
    span.start <= cursor && cursor <= span.end && /^const\s/.test(logicalText.slice(span.start, span.end))
  );
};

/** Parse the closed slot mapping. The caller retains ordinary declaration
 * identity and Module scope authority; an entry itself is never executable. */
export const parseDslModuleExportBlock = (logicalText: string, namespaceTransition?: true): DslModuleExportBlockParseResult | null => {
  const header = /^export\s*\{/.exec(logicalText);
  if (!header) return null;
  const open = header[0].length - 1;
  const end = logicalText.trimEnd().length;
  if (logicalText[end - 1] !== "}") {
    return { entries: [], diagnostics: [{
      code: "module-export-block-unclosed", message: "export ブロックを閉じる「}」が必要です。",
      span: { start: open, end: open + 1 }
    }] };
  }
  const entries: DslModuleExportEntry[] = [];
  const diagnostics: DslModuleExportBlockParseResult["diagnostics"][number][] = [];
  const names = new Map<string, DslSpan>();
  const spans = moduleExportEntrySpans(logicalText, { start: open + 1, end: end - 1 });
  for (const [index, span] of spans.entries()) {
    if (span.start === span.end && index === spans.length - 1) continue;
    if (/^const\s/.test(logicalText.slice(span.start, span.end))) {
      // An authored newline or comma is required between two const
      // declarations. A nested delimiter or string is never an entry break.
      const constTokens = splitDslTopLevelSpans(logicalText, span, " ")
        .filter(token => logicalText.slice(token.start, token.end) === "const");
      if (constTokens.length > 1) {
        diagnostics.push({ code: "module-export-entry-invalid", message: "公開 const の間に改行かコンマが必要です。", span: constTokens[1]! });
        continue;
      }
      const parsed = parseDslTypedDeclarationStatement(logicalText.slice(span.start, span.end));
      if (parsed.diagnostics.length || !parsed.statement?.nameSpan || !parsed.statement.valueType) {
        diagnostics.push(...(parsed.diagnostics.length ? parsed.diagnostics.map(item => ({
          ...item, span: { start: span.start + item.span.start, end: span.start + item.span.end }
        })) : [{ code: "module-export-entry-invalid", message: "const 宣言が必要です。", span }]));
        continue;
      }
      const { name, nameSpan: relative } = parsed.statement;
      const nameSpan = { start: span.start + relative.start, end: span.start + relative.end };
      const key = moduleExportNameKey(name, false);
      const firstNameSpan = names.get(key);
      if (firstNameSpan) {
        diagnostics.push({ code: "module-export-name-duplicate", message: "公開名が重複しています。", span: nameSpan, firstNameSpan });
        continue;
      }
      names.set(key, nameSpan);
      entries.push({ name, nameSpan, targetSpan: nameSpan, targetSegments: [{ name, ...nameSpan }], shorthand: true, directConstSpan: span });
      continue;
    }
    const possibleLayerKeyword = layerKeywordAt(logicalText, span.start, span.end);
    const afterKeyword = possibleLayerKeyword
      ? trimSpan(logicalText, possibleLayerKeyword.end, span.end).start : span.start;
    // A colon immediately after the word (with optional whitespace) makes
    // the word itself the ordinary public name, not a Layer keyword.
    const publicLayerKeywordSpan = logicalText[afterKeyword] === ":" ? undefined : possibleLayerKeyword;
    const nameStart = publicLayerKeywordSpan ? afterKeyword : span.start;
    const parsedName = readDslReferencePathSegments(logicalText, nameStart, span.end);
    const name = parsedName.kind === "valid" && !parsedName.absolute && parsedName.segments.length === 1
      ? parsedName.segments[0] : undefined;
    const nameEnd = name && trimDslSpan(logicalText, { start: name.end, end: span.end }).start;
    const optionalMarkerSpan = nameEnd !== undefined && logicalText.slice(nameEnd, nameEnd + 2) === "?:"
      ? { start: nameEnd, end: nameEnd + 1 } : undefined;
    const delimiter = optionalMarkerSpan?.end ?? nameEnd;
    const nameToken = name && logicalText.slice(name.start, name.end);
    if (!name || !name.name || !nameToken ||
        IDENTIFIER_PATTERN.exec(nameToken)?.[0] !== nameToken ||
        delimiter === undefined || (delimiter !== span.end && logicalText[delimiter] !== ":")) {
      diagnostics.push({ code: "module-export-entry-invalid", message: "公開名: 内部参照 の形式が必要です。", span });
      continue;
    }
    const nameSpan = { start: name.start, end: name.end };
    const shorthand = delimiter === span.end;
    const targetSpan = shorthand
      ? { start: publicLayerKeywordSpan?.start ?? name.start, end: name.end }
      : trimDslSpan(logicalText, { start: delimiter + 1, end: span.end });
    const layerKeywordSpan = shorthand ? publicLayerKeywordSpan : layerKeywordAt(logicalText, targetSpan.start, targetSpan.end);
    if (Boolean(publicLayerKeywordSpan) !== Boolean(layerKeywordSpan)) {
      diagnostics.push({
        code: "module-export-entry-invalid",
        message: "Layer を公開する場合は公開名と内部参照の両方に layer が必要です。",
        span
      });
      continue;
    }
    const referenceStart = layerKeywordSpan ? trimSpan(logicalText, layerKeywordSpan.end, targetSpan.end).start : targetSpan.start;
    const text = logicalText.slice(referenceStart, targetSpan.end);
    const parsed = parseDslSourceReference(text);
    const segments = readDslReferencePathSegments(logicalText, referenceStart, targetSpan.end);
    if (namespaceTransition && parsed.kind === "valid" && parsed.reference.path.moduleBody) {
      diagnostics.push({ code: "namespace-module-root-retired", message: "module:: は廃止されました。定義ルートの :: を使用してください。",
        span: { start: referenceStart, end: referenceStart + "module::".length } });
      continue;
    }
    const moduleBodyPath = parsed.kind === "valid" && parsed.reference.path.moduleBody &&
      parsed.reference.pathRange.end === text.length && !layerKeywordSpan ? parsed.reference.path : undefined;
    const bareDeclaration = parsed.kind === "valid" && (!parsed.reference.path.absolute || namespaceTransition) && !parsed.reference.path.moduleBody &&
      parsed.reference.pathRange.end === text.length && segments.kind === "valid" && segments.end === targetSpan.end;
    const operand = !bareDeclaration && !layerKeywordSpan && !shorthand
      ? parseDslAuthoredConstructionInputReference(text) ?? parseDslAuthoredGeometryOperandReference(text) ??
        (parsed.kind === "valid" && parsed.reference.occurrenceIndex !== null && parsed.reference.property === null
          ? parsed.reference : null)
      : null;
    const referenceOperand = operand && !operand.path.moduleBody && !operand.path.absolute && segments.kind === "valid" ? text : undefined;
    if ((!bareDeclaration && !referenceOperand && !moduleBodyPath) || segments.kind !== "valid") {
      diagnostics.push({ code: "module-export-target-invalid", message: "Module 内の宣言を指す参照が必要です。", span: targetSpan });
      continue;
    }
    if (optionalMarkerSpan && (!bareDeclaration || layerKeywordSpan || shorthand || segments.segments.length !== 2)) {
      diagnostics.push({ code: "module-export-target-invalid", message: "conditional export には静的 Group 内の point 参照が必要です。", span: targetSpan });
      continue;
    }
    const nameKey = moduleExportNameKey(name.name, layerKeywordSpan !== undefined);
    const firstNameSpan = names.get(nameKey);
    if (firstNameSpan) {
      diagnostics.push({ code: "module-export-name-duplicate", message: "公開名が重複しています。", span: nameSpan, firstNameSpan });
      continue;
    }
    names.set(nameKey, nameSpan);
    entries.push({
      name: name.name, nameSpan, targetSpan,
      ...(optionalMarkerSpan ? { optionalMarkerSpan } : {}),
      targetSegments: moduleBodyPath ? segments.segments.slice(1) : segments.segments,
      ...(moduleBodyPath ? { moduleBodyPath } : {}),
      ...(referenceOperand ? { referenceOperand } : {}),
      ...(shorthand ? { shorthand: true as const } : {}),
      ...(layerKeywordSpan && publicLayerKeywordSpan ? { layerKeywordSpan, publicLayerKeywordSpan } : {})
    });
  }
  return { entries, diagnostics };
};
