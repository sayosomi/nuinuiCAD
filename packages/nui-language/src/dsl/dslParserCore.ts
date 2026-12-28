import { readDslReferencePathSegments } from "./dslReferenceTokens";
import { parseGeometrySetHeader, parseGeometrySetApplyHeader } from "./dslGeometrySetParser";
import { scanLabelTextTemplate, templateLineBreaksWithinHoles } from "../scalars/textTemplateScan";
import { reportRetiredActivityGates } from "./activityGateTransition";
import { matchingDslDelimiter, MISSING_ATTRIBUTE_VALUE_CODE, scanCallArgs, scanDslNesting } from "./dslArgScanner";
import { classifyCopyMembers, parseDslExtract, extractMemberStatements } from "./dslExtractParser";
import { parseDslRecordDefinitionStatement } from "./dslRecordParser";
import type {
  DslAttribute,
  DslDiagnostic,
  DslLayerConfiguration,
  DslGeometrySetSelector,
  DslSpan,
  DslStatement,
  DslStatementBase,
  DslModifierProperty,
  ParseDslResult
} from "./dslTypes";
import type {
  DrawingModifierFill,
  DrawingModifierStrokeStyle,
  DrawingModifierStrokeColor
} from "../types/geometry";
import { isAuthoredDslName, isBareDslIdentifierChar, isDslNamedLayerVisibilityName, isDslSymbolicOperatorChar, splitDslTerms, unquoteDslString } from "./dslTokens";
import {
  createLogicalStatementSourceMap,
  logicalSubstatement,
  logicalTextWithPhysicalNewlines,
  physicalSpanForLogicalRange,
  physicalSpanForStatement,
  type DslPhysicalSpan,
  type LogicalStatement,
  type SourceSnapshot
} from "./logicalStatementSourceMap";
import {
  CONSTRUCTION_CATEGORY_MISMATCH_CODE,
  parseDslCallStatement,
  parseNameWithModifiers,
  type DslCallDiagnostic,
  UNCLOSED_CALL_CODE,
  type DslCallParseResult,
  type DslCallStatement
} from "./dslCallParser";
import { createNuiDiagnosticSourceProjection } from "../nuiDiagnostics";
import { parseSewingStatement, sewingPlacementError } from "./dslSewingParser";
import { parseDslSettingsStatement, type DslSettingsParseResult, type DslSettingsStatement } from "./dslSettingsParser";
import {
  parseDslTypedDeclarationStatement,
  type DslDeclarationParseResult,
  type DslTypedDeclarationStatement
} from "./dslDeclarationParser";
import { parseDslNextStatement, type DslNextParseResult, type DslNextStatement } from "./dslNextParser";
import {
  parseDslModuleStatement,
  type DslModuleParsedStatement,
  type DslModuleParseResult
} from "./dslModuleParser";
import { parseDslExportStatement, parseDslModuleExportBlock } from "./dslExportParser";
import {
  directRootExampleImportOwner,
  parseDslFileReExportStatement,
  parseDslImportStatement,
  type DslFileReExportParsedStatement,
  type DslImportParsedStatement
} from "./dslMultiDocumentSyntax";
import { isCompilableDslStatement } from "./dslCompilationGuard";
import { parseDslAuthoredGeometryOperandReference, parseDslSourceReference, parseDslSourceReferenceAt } from "./dslReferenceTokens";
import {
  modifierAutoContrastCall,
  modifierPropertyAuthoringTokens,
  modifierConstReference,
  modifierPublicColorReference,
  modifierStylePaintRead,
  modifierOptionalPaintCoalesce,
  parseModifierColorValue,
  parseModifierFillOpacityValue,
  parseModifierFillValue,
  parseModifierLineTypeValue,
  parseModifierVisibleValue,
  parseModifierWidthValue
} from "./dslModifierAuthoring";
import { calculationOnlyInstanceHead, dslStatementKeywords } from "./dslStatementKeywords";
import { authoredReferenceSlotOwnerFor, coordinateDraftMarkerFor, UNASSIGNED_GEOMETRY_REFERENCE_TOKEN, structuredReferenceMarkersFor, unassignedReferenceForOrdinaryArgument } from "./dslUnassignedReference";

export { dslStatementKeywordCompletions, dslStatementKeywords } from "./dslStatementKeywords";

// category キーワードは P3(dslCallParser)へ、設定文キーワードは P4(dslSettingsParser)へ。
// 集合は互いに素(重複キーワードなし)。
const callCategoryKeywords = new Set<string>([
  dslStatementKeywords.point,
  dslStatementKeywords.line,
  dslStatementKeywords.path,
  dslStatementKeywords.curve,
  dslStatementKeywords.arc,
  dslStatementKeywords.text,
  dslStatementKeywords.image,
  dslStatementKeywords.group,
  dslStatementKeywords.conditional,
  dslStatementKeywords.for
]);

const settingsKeywords = new Set<string>([
  dslStatementKeywords.version,
  dslStatementKeywords.layout,
  dslStatementKeywords.print,
  dslStatementKeywords.svg,
  dslStatementKeywords.place
]);

// const routes to its own focused parser (P5, dslDeclarationParser),
// disjoint from the call-category && settings keyword sets above.
const declarationKeywords = new Set<string>([dslStatementKeywords.constDeclaration]);

// Bare mutation-statement keywords (P3/dslCallParser's bare-call branch):
// the construction keyword itself leads the statement, with no
// `<category> <name> =` prefix. See dslConstructions.ts's "mutation" category.
const mutationKeywords = new Set<string>([
  dslStatementKeywords.edge,
  dslStatementKeywords.extend,
  dslStatementKeywords.move,
  dslStatementKeywords.mirrorMove,
  dslStatementKeywords.reverseStatement
]);

const nonElementKinds = new Set<DslStatement["kind"]>([
  "example",
  "namespace",
  "geometrySet",
  "geometrySetApply",
  "extract",
  "layerDeclaration",
  "sewing",
  "layout",
  "print",
  "svg",
  "import",
  "fileReExport",
  "version",
  "place",
  "moduleDefinition",
  "modifierDefinition",
  "modifierProperty",
  "modifierProfileBlock",
  "moduleInstance",
  "recordDefinition",
  "recordComputedField",
  "typedDeclaration",
  "transformation",
  "next",
  "blockEnd",
  "blockElse"
]);

export const isElementDslStatement = (statement: DslStatement) =>
  !nonElementKinds.has(statement.kind);

const attrValue = (attrs: DslAttribute[], key: string) =>
  attrs.find((attr) => attr.key === key)?.value;

const exactUnknownNameDiagnosticCodes = new Set([
  "unknown-dsl-keyword",
  "retired-visibility-statement",
  "unknown-type",
  "unknown-construction",
  CONSTRUCTION_CATEGORY_MISMATCH_CODE,
  "unknown-construction-argument",
  "layer-membership-invalid-clause",
  "layer-membership-reference-required",
  "layer-membership-invalid-reference"
]);

const diagnostic = (
  line: number,
  message: string,
  code?: string,
  physicalSpan?: DslPhysicalSpan,
  presentation?: DslDiagnostic["presentation"]
): DslDiagnostic => ({
  severity: "error",
  line,
  column: 1,
  message,
  ...(code ? { code } : {}),
  ...(physicalSpan ? { physicalSpan } : {}),
  ...(presentation ? { presentation } : code ? { presentation: { key: `diagnostic.${code}` } } : {}),
  ...(code && exactUnknownNameDiagnosticCodes.has(code) ? { exactSpanOnly: true as const } : {})
});

type ParsedLine = { statement?: DslStatement; diagnostics: DslDiagnostic[] };

type StatementCommonFields = {
  name: string;
  nameSpan: DslSpan | null;
  keywordSpan: DslSpan;
  opensBlock: boolean;
  payloadSpans: Record<string, DslSpan>;
  attrs: DslAttribute[];
  modifierNames?: readonly string[];
  modifierNameSpans?: readonly DslSpan[];
  layerReference?: string;
  layerReferenceSpan?: DslSpan;
};

const baseFrom = (parsed: StatementCommonFields, line: number, endLine: number): DslStatementBase => ({
  line,
  endLine,
  name: parsed.name,
  nameSpan: parsed.nameSpan,
  keywordSpan: parsed.keywordSpan,
  opensBlock: parsed.opensBlock,
  payloadSpans: parsed.payloadSpans,
  enclosing: null,
  attrs: parsed.attrs,
  // parseLine is deliberately source-map agnostic. parseDslSnapshot decorates
  // this temporary shape before exposing it to callers.
  sourceRevision: 0,
  documentRange: { from: 0, to: 0, startLine: line, endLine, sourceRevision: 0 },
  physicalSpan: { segments: [], sourceRevision: 0 },
  ...(parsed.modifierNames ? { modifierNames: parsed.modifierNames } : {}),
  ...(parsed.modifierNameSpans ? { modifierNameSpans: parsed.modifierNameSpans } : {}),
  ...(parsed.layerReference !== undefined ? { layerReference: parsed.layerReference } : {}),
  ...(parsed.layerReferenceSpan ? { layerReferenceSpan: parsed.layerReferenceSpan } : {})
});

// if/for のヘッダ位置引数(condition/variable)は registry 上 positional
// (`key: null`)で scanned されるため P3 の attrsFromArgs には現れない。
// P6 applyArgs はこれらを構文名(condition/variable)で byName 参照するため、
// 同じ構文名をキーにした合成 DslAttribute として attrs へ差し戻す。
const positionalArgNameByCategory: Record<string, string> = {
  if: "condition",
  for: "variable"
};

const withSyntheticPositionalAttr = (call: DslCallStatement, base: DslStatementBase): DslStatementBase => {
  const argName = positionalArgNameByCategory[call.category];
  const positional = argName ? call.args.find((item) => item.key === null) : undefined;
  if (!argName || !positional) return base;
  const synthetic: DslAttribute = {
    key: argName,
    value: positional.value,
    keyStart: positional.valueSpan.start,
    valueStart: positional.valueSpan.start,
    valueEnd: positional.valueSpan.end
  };
  return { ...base, attrs: [synthetic, ...base.attrs] };
};

const callStatementToDslStatement = (
  call: DslCallStatement,
  line: number,
  endLine: number,
  exportInfo?: { exportSpan: DslSpan }
): DslStatement => {
  const base = withSyntheticPositionalAttr(call, baseFrom(call, line, endLine));
  if (call.category === "group") {
    return { ...base, kind: "group" };
  }
  if (call.category === "transformation") {
    return {
      ...base,
      kind: "transformation",
      construction: call.construction as "edge" | "extend" | "move" | "mirrorMove" | "reverse",
      targets: call.transformationTargets ?? [],
      targetSpan: call.transformationTargetSpan!,
      stageName: call.stageName ?? null,
      stageNameSpan: call.stageNameSpan ?? null
    };
  }
  return {
    ...base,
    kind: "element",
    type: call.elementType,
    category: call.category,
    construction: call.construction,
    exported: Boolean(exportInfo),
    exportSpan: exportInfo?.exportSpan ?? null,
    ...(call.layerReference !== undefined ? { layerReference: call.layerReference } : {}),
    ...(call.layerReferenceSpan ? { layerReferenceSpan: call.layerReferenceSpan } : {}),
    ...(call.forSource !== undefined ? { forSource: call.forSource, forSourceSpan: call.forSourceSpan } : {}),
    ...(call.forCarries ? { forCarries: call.forCarries } : {})
  };
};

const moduleStatementToDslStatement = (
  parsed: DslModuleParsedStatement,
  line: number,
  endLine: number
): DslStatement => {
  const base = baseFrom(parsed, line, endLine);
  if (parsed.kind === "moduleDefinition") {
    return {
      ...base,
      kind: "moduleDefinition",
      parameters: parsed.parameters,
      exported: parsed.exported ?? false,
      exportSpan: parsed.exportSpan ?? null
    };
  }
  return {
    ...base,
    kind: "moduleInstance",
    ...(parsed.calculationOnly ? { calculationOnly: true as const } : {}),
    moduleName: parsed.moduleName,
    moduleNameSpan: parsed.moduleNameSpan,
    options: parsed.options,
    arguments: parsed.arguments
  };
};

const multiDocumentStatementToDslStatement = (
  parsed: DslImportParsedStatement | DslFileReExportParsedStatement,
  line: number,
  endLine: number
): DslStatement => {
  const base = baseFrom(parsed, line, endLine);
  if (parsed.kind === "import") {
    return {
      ...base,
      kind: "import",
      importPath: parsed.importPath,
      importPathSpan: parsed.importPathSpan,
      alias: parsed.alias,
      aliasSpan: parsed.aliasSpan
    };
  }
  return {
    ...base,
    kind: "fileReExport",
    targetReference: parsed.targetReference,
    targetSpan: parsed.targetSpan,
    importAlias: parsed.importAlias,
    importAliasSpan: parsed.importAliasSpan,
    exportedName: parsed.exportedName,
    exportedNameSpan: parsed.exportedNameSpan
  };
};

const settingsStatementToDslStatement = (settings: DslSettingsStatement, line: number, endLine: number): DslStatement => {
  const base = baseFrom(settings, line, endLine);
  switch (settings.kind) {
    case "version":
      return { ...base, kind: "version", value: settings.value ?? "" };
    case "place": {
      const group = settings.args.find((arg) => arg.key === null)?.value ?? "";
      return { ...base, kind: "place", group };
    }
    case "layout":
      return { ...base, kind: "layout" };
    case "print":
      return { ...base, kind: "print" };
    case "svg":
      return { ...base, kind: "svg" };
  }
};

const declarationStatementToDslStatement = (
  decl: DslTypedDeclarationStatement,
  line: number,
  endLine: number
): DslStatement => ({
  ...baseFrom(decl, line, endLine),
  kind: "typedDeclaration",
  bindingKind: decl.bindingKind,
  valueType: decl.valueType,
  choiceOptionSpans: decl.choiceOptionSpans,
  initializer: decl.initializer,
  exported: decl.exported ?? false,
  exportSpan: decl.exportSpan ?? null
});

const nextStatementToDslStatement = (
  next: DslNextStatement,
  line: number,
  endLine: number
): DslStatement => ({
  ...baseFrom(next, line, endLine),
  kind: "next",
  expression: next.expression,
  expressionSpan: next.expressionSpan
});

type ParsedModifierDefinition = StatementCommonFields & {
  visible: boolean | null;
  widthPx: number | null;
  lineType: DrawingModifierStrokeStyle | null;
  color: DrawingModifierStrokeColor | null;
  fill: DrawingModifierFill | null;
  background: DrawingModifierFill | null;
  fillOpacity: number | null;
};

type ParsedModifierProfileBlock = StatementCommonFields & {
  profileName: string;
  profileNameSpan: DslSpan;
};

type ParsedModifierProperty = {
  property: DslModifierProperty;
  keywordSpan: DslSpan;
  name: string;
  nameSpan: DslSpan;
  payloadSpans: Record<string, DslSpan>;
  attrs: DslAttribute[];
  opensBlock: false;
};


const parseModifierDefinition = (
  logicalText: string,
  opensOnNextLine: boolean,
  diagnostics: DslDiagnostic[],
  line: number
): ParsedModifierDefinition | null => {
  const keyword = dslStatementKeywords.style;
  const keywordSpan = { start: 0, end: keyword.length };
  const restStart = keyword.length;
  const trimmedEnd = logicalText.trimEnd().length;
  const inlineBrace = logicalText[trimmedEnd - 1] === "{";
  const nameEnd = inlineBrace ? trimmedEnd - 1 : logicalText.length;
  const nameSpan = (() => {
    let start = restStart;
    let end = nameEnd;
    while (start < end && /\s/.test(logicalText[start]!)) start += 1;
    while (end > start && /\s/.test(logicalText[end - 1]!)) end -= 1;
    return { start, end };
  })();
  if (nameSpan.start === nameSpan.end) {
    diagnostics.push(diagnostic(line, "style には名前が必要です。", "style-missing-name"));
  } else {
    const rawName = logicalText.slice(nameSpan.start, nameSpan.end);
    const quoted = (rawName.startsWith("\"") && rawName.endsWith("\"")) ||
      (rawName.startsWith("'") && rawName.endsWith("'"));
    if (!quoted && [...rawName].some((character) => !isBareDslIdentifierChar(character))) {
      diagnostics.push(diagnostic(line, "style の名前には引用符なしの識別子を指定してください。", "style-invalid-name"));
    }
  }
  if (inlineBrace && trimmedEnd < logicalText.length && logicalText.slice(trimmedEnd).trim()) {
    diagnostics.push(diagnostic(line, "style ブロックの「{」の後に余分なトークンがあります。", "trailing-token-after-block"));
  }
  const opensBlock = inlineBrace || opensOnNextLine;
  if (!opensBlock) diagnostics.push(diagnostic(
    line,
    "style にはブロックが必要です。",
    "missing-block",
    undefined,
    { key: "diagnostic.missing-block", parameters: { category: "style" } }
  ));
  return {
    name: nameSpan.start === nameSpan.end ? "" : unquoteDslString(logicalText.slice(nameSpan.start, nameSpan.end)),
    nameSpan: nameSpan.start === nameSpan.end ? null : nameSpan,
    keywordSpan,
    opensBlock,
    payloadSpans: nameSpan.start === nameSpan.end ? {} : { name: nameSpan },
    attrs: [],
    visible: null,
    widthPx: null,
    lineType: null,
    color: null,
    fill: null,
    background: null,
    fillOpacity: null
  };
};

const topLevelComma = (source: string, start: number, end: number) => {
  let quote: string | null = null;
  let depth = 0;
  for (let index = start; index < end; index += 1) {
    const character = source[index];
    if (quote) {
      if (character === quote && source[index - 1] !== "\\") quote = null;
      continue;
    }
    if ((character === "\"" || character === "'") && source[index - 1] !== "\\") {
      quote = character;
    } else if (character === "(" || character === "[") {
      depth += 1;
    } else if (character === ")" || character === "]") {
      depth -= 1;
    } else if (character === "," && depth === 0) {
      return index;
    }
  }
  return -1;
};

const parseModifierProperty = (
  logicalText: string,
  diagnostics: DslDiagnostic[],
  line: number
): ParsedModifierProperty | null => {
  const match = logicalText.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*:/);
  if (!match) return null;
  const key = match[1]!;
  const keyStart = 0;
  const keyEnd = key.length;
  const colon = logicalText.indexOf(":", keyEnd);
  const codeEnd = logicalText.trimEnd().length;
  const hasTrailingComma = logicalText[codeEnd - 1] === ",";
  const valueEndLimit = hasTrailingComma ? codeEnd - 1 : codeEnd;
  let valueStart = colon + 1;
  while (valueStart < valueEndLimit && /\s/.test(logicalText[valueStart]!)) valueStart += 1;
  let valueEnd = valueEndLimit;
  while (valueEnd > valueStart && /\s/.test(logicalText[valueEnd - 1]!)) valueEnd -= 1;
  const extraComma = topLevelComma(logicalText, valueStart, valueEnd);
  if (extraComma >= 0) {
    diagnostics.push(diagnostic(line, "style ブロックでは1行に1つのプロパティだけ指定できます。", "style-property-multiple-per-line"));
    valueEnd = extraComma;
    while (valueEnd > valueStart && /\s/.test(logicalText[valueEnd - 1]!)) valueEnd -= 1;
  }
  if (valueStart === valueEnd) diagnostics.push(diagnostic(
    line,
    `style プロパティ「${key}」の値がありません。`,
    "style-property-missing-value",
    undefined,
    { key: "diagnostic.style-property-missing-value", parameters: { property: key } }
  ));
  const property: DslModifierProperty = {
    key,
    value: logicalText.slice(valueStart, valueEnd),
    keySpan: { start: keyStart, end: keyEnd },
    valueSpan: { start: valueStart, end: valueEnd },
    hasTrailingComma,
    authoringTokens: modifierPropertyAuthoringTokens(key, logicalText.slice(valueStart, valueEnd), { start: valueStart, end: valueEnd })
  };
  const autoContrast = modifierAutoContrastCall(key, property.value);
  const argument = autoContrast?.kind === "argument" ? autoContrast.operand.span : undefined;
  return {
    property,
    keywordSpan: { start: keyStart, end: keyEnd },
    name: key,
    nameSpan: { start: keyStart, end: keyEnd },
    payloadSpans: { value: property.valueSpan, ...(argument ? {
      autoContrastArgument: { start: valueStart + argument.start, end: valueStart + argument.end }
    } : {}) },
    attrs: [],
    opensBlock: false
  };
};

const parseModifierWidth = (
  value: string,
  diagnostics: DslDiagnostic[],
  line: number
): number | null => {
  const parsed = parseModifierWidthValue(value);
  if ("message" in parsed) {
    diagnostics.push(diagnostic(line, parsed.message, parsed.code));
    return null;
  }
  return parsed.value;
};

const parseModifierLineType = (
  value: string,
  diagnostics: DslDiagnostic[],
  line: number
): DrawingModifierStrokeStyle | null => {
  const parsed = parseModifierLineTypeValue(value);
  if ("message" in parsed) {
    diagnostics.push(diagnostic(line, parsed.message, parsed.code));
    return null;
  }
  return parsed.value;
};

const parseModifierColor = (
  value: string,
  diagnostics: DslDiagnostic[],
  line: number
): DrawingModifierStrokeColor | null => {
  const parsed = parseModifierColorValue(value);
  if ("message" in parsed) {
    diagnostics.push(diagnostic(line, parsed.message, parsed.code));
    return null;
  }
  return parsed.value;
};

const parseModifierVisible = (
  value: string,
  diagnostics: DslDiagnostic[],
  line: number
): boolean | null => {
  const parsed = parseModifierVisibleValue(unquoteDslString(value));
  if ("message" in parsed) {
    diagnostics.push(diagnostic(line, parsed.message, parsed.code));
    return null;
  }
  return parsed.value;
};

const parseModifierFill = (
  property: "fill" | "background",
  value: string,
  diagnostics: DslDiagnostic[],
  line: number
): DrawingModifierFill | null => {
  const parsed = parseModifierFillValue(value, property);
  if ("message" in parsed) {
    diagnostics.push(diagnostic(line, parsed.message, parsed.code));
    return null;
  }
  return parsed.value;
};

const parseModifierFillOpacity = (
  value: string,
  diagnostics: DslDiagnostic[],
  line: number
): number | null => {
  const parsed = parseModifierFillOpacityValue(value);
  if ("message" in parsed) {
    diagnostics.push(diagnostic(line, parsed.message, parsed.code));
    return null;
  }
  return parsed.value;
};

const parseModifierProfileBlock = (
  logicalText: string,
  opensOnNextLine: boolean,
  diagnostics: DslDiagnostic[],
  line: number
): ParsedModifierProfileBlock => {
  const keyword = "for";
  const keywordSpan = { start: 0, end: keyword.length };
  const trimmedEnd = logicalText.trimEnd().length;
  const inlineBrace = logicalText[trimmedEnd - 1] === "{";
  const end = inlineBrace ? trimmedEnd - 1 : logicalText.length;
  let tokenStart = keyword.length;
  while (tokenStart < end && /\s/.test(logicalText[tokenStart]!)) tokenStart += 1;
  const raw = logicalText.slice(tokenStart, end).trim();
  const rawStart = tokenStart + logicalText.slice(tokenStart, end).indexOf(raw);
  const parsed = parseDslSourceReference(raw);
  let profileName = "";
  let profileNameSpan: DslSpan = { start: rawStart, end: rawStart };
  if (parsed.kind !== "valid") {
    diagnostics.push(diagnostic(
      line,
      `style の for は @profile 参照で指定してください: ${parsed.message}`,
      "style-profile-reference-invalid",
      undefined,
      { key: "diagnostic.style-profile-reference-invalid", parameters: { reference: raw } }
    ));
  } else {
    if (parsed.reference.property) {
      diagnostics.push(diagnostic(line, "style の for 参照には property を指定できません。", "style-profile-reference-property-not-allowed"));
    }
    profileName = parsed.reference.pathText;
    profileNameSpan = {
      start: rawStart + parsed.reference.pathRange.start,
      end: rawStart + parsed.reference.pathRange.end
    };
  }
  if (inlineBrace && trimmedEnd < logicalText.length && logicalText.slice(trimmedEnd).trim()) {
    diagnostics.push(diagnostic(line, "style の for ブロックの「{」の後に余分なトークンがあります。", "trailing-token-after-block"));
  }
  if (!inlineBrace && !opensOnNextLine) diagnostics.push(diagnostic(
    line,
    "style の for にはブロックが必要です。",
    "missing-block",
    undefined,
    { key: "diagnostic.missing-block", parameters: { category: "style for @profile" } }
  ));
  return {
    name: profileName,
    nameSpan: profileNameSpan,
    keywordSpan,
    opensBlock: inlineBrace || opensOnNextLine,
    payloadSpans: { profile: profileNameSpan },
    attrs: [],
    profileName,
    profileNameSpan
  };
};

const modifierDefinitionToDslStatement = (
  parsed: ParsedModifierDefinition,
  line: number,
  endLine: number
): DslStatement => ({
  ...baseFrom(parsed, line, endLine),
  kind: "modifierDefinition",
  visible: parsed.visible,
  widthPx: parsed.widthPx,
  lineType: parsed.lineType,
  color: parsed.color,
  fill: parsed.fill,
  background: parsed.background,
  fillOpacity: parsed.fillOpacity,
  properties: []
});

const modifierProfileBlockToDslStatement = (
  parsed: ParsedModifierProfileBlock,
  line: number,
  endLine: number
): DslStatement => ({
  ...baseFrom(parsed, line, endLine),
  kind: "modifierProfileBlock",
  profileName: parsed.profileName,
  profileNameSpan: parsed.profileNameSpan,
  properties: []
});

const modifierPropertyToDslStatement = (
  parsed: ParsedModifierProperty,
  line: number,
  endLine: number
): DslStatement => ({
  ...baseFrom(parsed, line, endLine),
  kind: "modifierProperty",
  property: parsed.property
});

const structuralStatement = (logical: LogicalStatement, kind: "blockEnd" | "blockElse"): DslStatement => ({
  line: logical.range.startLine,
  endLine: logical.range.endLine,
  name: "",
  nameSpan: null,
  keywordSpan: { start: 0, end: logical.logicalText.length },
  opensBlock: kind === "blockElse",
  payloadSpans: {},
  enclosing: null,
  attrs: [],
  sourceRevision: 0,
  documentRange: { from: 0, to: 0, startLine: logical.range.startLine, endLine: logical.range.endLine, sourceRevision: 0 },
  physicalSpan: { segments: [], sourceRevision: 0 },
  kind
});

const fromCall = (
  result: DslCallParseResult,
  line: number,
  endLine: number,
  project: (span: DslSpan) => DslPhysicalSpan | null,
  exportInfo?: { exportSpan: DslSpan }
): ParsedLine => {
  const diagnostics = result.diagnostics.map((item) =>
    diagnostic(line, item.message, item.code, project(item.span) ?? undefined, item.presentation)
  );
  if (!result.statement) return { diagnostics };
  return { statement: callStatementToDslStatement(result.statement, line, endLine, exportInfo), diagnostics };
};

const fromModule = (
  result: DslModuleParseResult,
  line: number,
  endLine: number,
  project: (span: DslSpan) => DslPhysicalSpan | null
): ParsedLine => {
  const diagnostics = result.diagnostics.map((item) =>
    diagnostic(line, item.message, item.code, project(item.span) ?? undefined, item.presentation)
  );
  if (!result.statement) return { diagnostics };
  return { statement: moduleStatementToDslStatement(result.statement, line, endLine), diagnostics };
};

const fromSettings = (
  result: DslSettingsParseResult,
  line: number,
  endLine: number,
  project: (span: DslSpan) => DslPhysicalSpan | null
): ParsedLine => {
  const diagnostics = result.diagnostics.map((item) =>
    diagnostic(line, item.message, item.code, project(item.span) ?? undefined, item.presentation)
  );
  if (!result.statement) return { diagnostics };
  return { statement: settingsStatementToDslStatement(result.statement, line, endLine), diagnostics };
};

const fromDeclaration = (
  result: DslDeclarationParseResult,
  line: number,
  endLine: number,
  project: (span: DslSpan) => DslPhysicalSpan | null
): ParsedLine => {
  const diagnostics = result.diagnostics.map((item) =>
    diagnostic(line, item.message, item.code, project(item.span) ?? undefined, item.presentation)
  );
  if (!result.statement) return { diagnostics };
  return { statement: declarationStatementToDslStatement(result.statement, line, endLine), diagnostics };
};

const fromNext = (
  result: DslNextParseResult,
  line: number,
  endLine: number,
  project: (span: DslSpan) => DslPhysicalSpan | null
): ParsedLine => {
  const diagnostics = result.diagnostics.map((item) =>
    diagnostic(line, item.message, item.code, project(item.span) ?? undefined, item.presentation)
  );
  if (!result.statement) return { diagnostics };
  return { statement: nextStatementToDslStatement(result.statement, line, endLine), diagnostics };
};

const fromImport = (
  logicalText: string,
  line: number,
  endLine: number,
  project: (span: DslSpan) => DslPhysicalSpan | null
): ParsedLine => {
  const parsed = parseDslImportStatement(logicalText);
  const diagnostics = parsed.diagnostics.map((item) =>
    diagnostic(line, item.message, item.code, project(item.span) ?? undefined, item.presentation)
  );
  if (!parsed.statement) return { diagnostics };
  return { statement: multiDocumentStatementToDslStatement(parsed.statement, line, endLine), diagnostics };
};

const fromFileReExport = (
  logicalText: string,
  line: number,
  endLine: number,
  project: (span: DslSpan) => DslPhysicalSpan | null
): ParsedLine => {
  const parsed = parseDslFileReExportStatement(logicalText);
  const diagnostics = parsed.diagnostics.map((item) =>
    diagnostic(line, item.message, item.code, project(item.span) ?? undefined, item.presentation)
  );
  if (!parsed.statement) return { diagnostics };
  return { statement: multiDocumentStatementToDslStatement(parsed.statement, line, endLine), diagnostics };
};

const leadingIdentifier = /^[A-Za-z_][A-Za-z0-9_]*/;

const parseSourceLayerDeclaration = (
  logicalText: string,
  diagnostics: DslDiagnostic[],
  line: number,
  endLine: number,
  project: (span: DslSpan) => DslPhysicalSpan | null
): DslStatement => {
  const keyword = dslStatementKeywords.layer;
  const keywordSpan = { start: 0, end: keyword.length };
  let start = keyword.length;
  while (start < logicalText.length && /\s/.test(logicalText[start]!)) start += 1;
  let end = logicalText.length;
  while (end > start && /\s/.test(logicalText[end - 1]!)) end -= 1;
  let afterName = start;
  while (afterName < end && (isBareDslIdentifierChar(logicalText[afterName]!) || logicalText.slice(afterName, afterName + 2) === "::")) {
    afterName += logicalText.slice(afterName, afterName + 2) === "::" ? 2 : 1;
  }
  const firstTokenEnd = afterName;
  while (afterName < end && /\s/.test(logicalText[afterName]!)) afterName += 1;
  // Only the contextual two-token form is a name configuration. A declaration
  // called all, including its own visible option, keeps its existing meaning.
  const namedSetting = logicalText.slice(start, firstTokenEnd) === "all" &&
    afterName > firstTokenEnd && afterName < end && logicalText[afterName] !== "(";
  const qualifier = namedSetting ? { start, end: firstTokenEnd } : undefined;
  if (namedSetting) start = afterName;
  const opening = namedSetting ? logicalText.indexOf("(", start) : logicalText[afterName] === "(" ? afterName : -1;
  let nameEnd = opening < 0 ? end : opening;
  while (nameEnd > start && /\s/.test(logicalText[nameEnd - 1]!)) nameEnd -= 1;
  const nameSpan = { start, end: nameEnd };
  const rawName = logicalText.slice(start, nameEnd);
  const name = start === nameEnd ? "" : unquoteDslString(rawName);
  const attrs: DslAttribute[] = [];
  const payloadSpans: Record<string, DslSpan> = start === nameEnd ? {} : { name: nameSpan };
  let configuration: DslLayerConfiguration | undefined;
  if (qualifier) {
    payloadSpans.layerNameQualifier = qualifier;
    if (rawName === "default") {
      configuration = { kind: "invalid" };
      diagnostics.push(diagnostic(line, "既定レイヤーは layer default で設定してください。", "layer-name-setting-default",
        project(nameSpan) ?? undefined));
    } else if (!isDslNamedLayerVisibilityName(rawName)) {
      configuration = { kind: "invalid" };
      diagnostics.push(diagnostic(line, "layer all には通常のレイヤー名を指定してください。", "layer-name-setting-invalid-name",
        project(nameSpan) ?? undefined));
    } else {
      configuration = { kind: "name" };
      if (opening < 0) {
        diagnostics.push(diagnostic(line, "layer all の表示設定には visible を一度だけ指定します。",
          "layer-invalid-visibility-options", project(nameSpan) ?? undefined));
      }
    }
  } else if (opening >= 0 && rawName === "default") {
    configuration = { kind: "default" };
  } else if (opening >= 0 && (rawName.includes(".") || rawName.includes("::"))) {
    const reference = parseDslAuthoredGeometryOperandReference(rawName);
    const member = reference?.postfix?.length === 1 ? reference.postfix[0] : undefined;
    if (member?.kind === "member" && !member.optional) {
      configuration = { kind: "public", reference: rawName };
      payloadSpans.layerMember = { start: start + member.nameRange.start, end: start + member.nameRange.end };
    } else {
      configuration = { kind: "invalid" };
      const partial = parseDslSourceReferenceAt(rawName, 0, rawName.length, {
        rolePostfix: true, allowIncompleteProperty: true
      });
      const tail = partial.kind === "valid" && partial.end === rawName.length && partial.reference.postfix?.length === 1
        ? partial.reference.postfix[0] : undefined;
      const incomplete = tail?.kind === "member" && !tail.optional && tail.name === "";
      diagnostics.push(diagnostic(line, "公開レイヤーの指定が不正です。",
        incomplete ? "layer-visibility-public-target-incomplete" : "layer-invalid-visibility-target",
        project(nameSpan) ?? undefined));
    }
  }
  if (opening >= 0) {
    const close = matchingDslDelimiter(logicalText, opening, end);
    if (close !== end - 1) {
      diagnostics.push(diagnostic(line, "layer の表示設定が不正です。", "layer-invalid-visibility-options",
        project({ start: opening, end }) ?? undefined));
    } else {
      const { args, errors } = scanCallArgs(logicalText, { start: opening + 1, end: close });
      diagnostics.push(...errors.map(item => {
        // A blank Layer setting must not publish a usable visibility state.
        const missingValue = item.code === MISSING_ATTRIBUTE_VALUE_CODE;
        return diagnostic(line, item.message, missingValue ? "layer-visibility-value-missing" : item.code,
          project(item.span) ?? undefined, missingValue ? undefined : item.presentation);
      }));
      const option = args.length === 1 ? args[0] : undefined;
      if (errors.length === 0 && option?.key === "visible" && option.keySpan) {
        attrs.push({
          key: option.key, value: option.value, keyStart: option.keySpan.start,
          valueStart: option.valueSpan.start, valueEnd: option.valueSpan.end
        });
        payloadSpans.visible = option.valueSpan;
      } else if (errors.length === 0) {
        diagnostics.push(diagnostic(line, "layer の表示設定には visible を一度だけ指定します。", "layer-invalid-visibility-options",
          project({ start: opening, end }) ?? undefined));
      }
    }
  }
  if (!name.trim()) {
    diagnostics.push(diagnostic(line, "layer には名前が必要です。", "layer-missing-name"));
  } else if (!configuration && [...rawName].some((character) => !isBareDslIdentifierChar(character))) {
    const quoted = (rawName.startsWith("\"") && rawName.endsWith("\"")) ||
      (rawName.startsWith("'") && rawName.endsWith("'"));
    diagnostics.push(diagnostic(
      line,
      quoted ? "layer の宣言名に引用符は使えません。" : "layer の名前が不正です。",
      quoted ? "quoted-identifier-not-allowed" : "layer-invalid-name",
      project(nameSpan) ?? undefined
    ));
  }
  return {
    line,
    endLine,
    name,
    nameSpan: start === nameEnd ? null : nameSpan,
    keywordSpan,
    opensBlock: false,
    payloadSpans,
    enclosing: null,
    attrs,
    sourceRevision: 0,
    documentRange: { from: 0, to: 0, startLine: line, endLine, sourceRevision: 0 },
    physicalSpan: { segments: [], sourceRevision: 0 },
    kind: "layerDeclaration",
    ...(configuration ? { configuration } : {})
  };
};

const invalidRecordBody = (line: number, span?: DslPhysicalSpan) =>
  diagnostic(line, "record 本体では読み取り専用の number const だけを宣言できます。", "record-body-invalid-statement", span);

const addComputedRecordField = (
  record: Extract<DslStatement, { kind: "recordDefinition" }>,
  member: Extract<DslStatement, { kind: "recordComputedField" }>,
  diagnostics: DslDiagnostic[]
) => {
  if (!member.name || member.initializer === "") return;
  if (record.fields.some(field => field.name === member.name) || record.computedFields?.some(field => field.name === member.name)) {
    diagnostics.push(diagnostic(member.line, `record field「${member.name}」が重複しています。`, "record-field-duplicate",
      member.namePhysicalSpan ?? undefined, { key: "diagnostic.record-field-duplicate", parameters: { name: member.name } }));
    return;
  }
  (record.computedFields ??= []).push(member);
};

const parseLine = (
  logicalText: string,
  line: number,
  endLine: number,
  opensOnNextLine: boolean,
  project: (span: DslSpan) => DslPhysicalSpan | null,
  stagedAuthoredEndpoint?: true,
): ParsedLine => {
  const sewing = parseSewingStatement(logicalText, opensOnNextLine);
  if (sewing) {
    const diagnostics = sewing.diagnostics.map(item => ({
      ...diagnostic(line, item.message, item.code, project(item.span) ?? undefined, item.presentation),
      column: item.span.start + 1,
    }));
    const parsed = sewing.statement;
    if (!parsed) return { diagnostics };
    return {
      statement: { ...baseFrom(parsed, line, endLine), kind: "sewing", operation: parsed.operation,
        exported: parsed.exported, exportSpan: parsed.exportSpan, members: parsed.members },
      diagnostics,
    };
  }
  if (/^stop(?:\s|$)/.test(logicalText)) {
    return fromSettings(parseDslSettingsStatement(logicalText, { opensBlock: opensOnNextLine }), line, endLine, project);
  }
  if (/^(?:export\s+)?record(?:\s|$)/.test(logicalText)) {
    const parsed = parseDslRecordDefinitionStatement(logicalText, { opensBlock: opensOnNextLine });
    const record = parsed.statement;
    const diagnostics = parsed.diagnostics.map(item => ({
      ...diagnostic(line, item.message, item.code, project(item.span) ?? undefined, item.presentation),
      column: item.span.start + 1
    }));
    if (!record) return { diagnostics };
    const statement: Extract<DslStatement, { kind: "recordDefinition" }> = {
      ...baseFrom(record, line, endLine), kind: "recordDefinition", exported: record.exported,
      exportSpan: record.exportSpan, fields: record.fields
    };
    const body = record.inlineBodySpan;
    if (body && body.start < body.end) {
      const raw = logicalText.slice(body.start, body.end);
      const inner = parseDslTypedDeclarationStatement(raw);
      const offset = (span: DslSpan): DslSpan => ({ start: body.start + span.start, end: body.start + span.end });
      for (const item of inner.diagnostics) diagnostics.push(diagnostic(line, item.message, item.code,
        project(offset(item.span)) ?? undefined, item.presentation));
      const decl = inner.statement;
      const annotationSpan = decl?.payloadSpans.type;
      if (!decl || decl.valueType?.kind !== "number" || !annotationSpan || raw.slice(annotationSpan.start, annotationSpan.end) !== "number") {
        diagnostics.push(invalidRecordBody(line, project(body) ?? undefined));
      } else {
        const spans = Object.fromEntries(Object.entries(decl.payloadSpans).map(([key, span]) => [key, offset(span)]));
        addComputedRecordField(statement, {
          ...baseFrom(decl, line, endLine), kind: "recordComputedField", initializer: decl.initializer,
          keywordSpan: offset(decl.keywordSpan), nameSpan: decl.nameSpan ? offset(decl.nameSpan) : null, payloadSpans: spans,
          namePhysicalSpan: decl.nameSpan ? project(offset(decl.nameSpan)) : null,
          keywordPhysicalSpan: project(offset(decl.keywordSpan)),
          payloadPhysicalSpans: Object.fromEntries(Object.entries(spans).map(([key, span]) => [key, project(span)]))
        }, diagnostics);
      }
    }
    return { statement, diagnostics };
  }
  const keyword = logicalText.match(leadingIdentifier)?.[0] ?? "";
  const collection = keyword === "group" ? parseGeometrySetHeader(logicalText) : null;
  if (collection) {
    if (collection.kind === "invalid" || opensOnNextLine) {
      return { diagnostics: [diagnostic(line, "Group集合には名前と namespace::* または図形参照配列が必要です。", "geometry-set-invalid-header",
        project(collection.kind === "invalid" ? collection.span : collection.nameSpan) ?? undefined)] };
    }
    return {
      statement: { ...baseFrom({
        name: collection.name, nameSpan: collection.nameSpan, keywordSpan: { start:0, end:keyword.length },
        opensBlock:false,payloadSpans:{},attrs:[]
      },line,endLine), kind:"geometrySet", selectors:collection.selectors },
      diagnostics:[]
    };
  }
  if(keyword==="apply"){
    const assignment=parseGeometrySetApplyHeader(logicalText);
    if(!assignment||assignment.kind==="invalid"||opensOnNextLine)return{diagnostics:[
      diagnostic(line,"apply には Group と layer または style の参照を指定してください。","geometry-set-apply-invalid-header",
        project(assignment?.kind==="invalid"?assignment.span:{start:0,end:keyword.length})??undefined)
    ]};
    return{statement:{...baseFrom({
      name:"",nameSpan:null,keywordSpan:{start:0,end:keyword.length},opensBlock:false,
      payloadSpans:assignment.payloadSpans,attrs:assignment.attrs
    },line,endLine),kind:"geometrySetApply",target:assignment.target,attributes:assignment.attributes},diagnostics:[]};
  }
  if (keyword === "namespace") {
    // The new statement uses the same logical statement, identifier and
    // physical-span machinery. It deliberately accepts no drawing attributes.
    const brace = opensOnNextLine ? null : /\{\s*$/.exec(logicalText);
    const end = brace?.index ?? logicalText.length;
    const name = logicalText.slice(keyword.length, end).trim();
    const start = logicalText.indexOf(name, keyword.length);
    if ((!brace && !opensOnNextLine) || !isAuthoredDslName(name) || name.startsWith("@")) {
      return { diagnostics: [diagnostic(line, "namespace には名前とブロックだけを指定してください。",
        "invalid-namespace-header", project({ start: 0, end: keyword.length }) ?? undefined)] };
    }
    return {
      statement: {
        ...baseFrom({
          name, nameSpan: { start, end: start + name.length }, keywordSpan: { start: 0, end: keyword.length },
          opensBlock: true, payloadSpans: {}, attrs: []
        }, line, endLine),
        kind: "namespace"
      },
      diagnostics: []
    };
  }
  if (keyword === dslStatementKeywords.example) {
    const invalidHeader = () => ({
      diagnostics: [diagnostic(line, "example は名前を持たないブロックです。", "invalid-example-header")]
    });
    const suffix = logicalText.slice(keyword.length);
    const brace = opensOnNextLine ? null : /\{\s*$/.exec(suffix);
    if (!opensOnNextLine && !brace) return invalidHeader();
    const end = brace ? keyword.length + brace.index : logicalText.length;
    const header = logicalText.slice(keyword.length, end).trim();
    if (header && !header.startsWith("[")) return invalidHeader();
    const issues: DslCallDiagnostic[] = [];
    const selectors = header
      ? parseNameWithModifiers(logicalText, { start: keyword.length, end }, issues, false, true)
      : undefined;
    if (selectors?.name || issues.some(issue =>
      issue.code === "style-reference-list-unclosed" || issue.code === "style-reference-list-trailing-token")) {
      return invalidHeader();
    }
    return { statement: {
      ...baseFrom({
        name: "", nameSpan: null, keywordSpan: { start: 0, end: keyword.length },
        opensBlock: true, payloadSpans: {}, attrs: [],
        modifierNames: selectors?.modifierNames,
        modifierNameSpans: selectors?.modifierNameSpans
      }, line, endLine),
      kind: "example"
    }, diagnostics: issues.map(issue => ({
      ...diagnostic(line, issue.message, issue.code, project(issue.span) ?? undefined, issue.presentation),
      column: issue.span.start + 1
    })) };
  }
  if (keyword === dslStatementKeywords.import) {
    return fromImport(logicalText, line, endLine, project);
  }
  if (keyword === dslStatementKeywords.module) {
    return fromModule(parseDslModuleStatement(logicalText, { opensBlock: opensOnNextLine }), line, endLine, project);
  }
  if (keyword === dslStatementKeywords.instance || calculationOnlyInstanceHead.test(logicalText)) {
    return fromModule(parseDslModuleStatement(logicalText, { opensBlock: opensOnNextLine }), line, endLine, project);
  }
  if (keyword === dslStatementKeywords.style) {
    const modifierDiagnostics: DslDiagnostic[] = [];
    const parsed = parseModifierDefinition(logicalText, opensOnNextLine, modifierDiagnostics, line)!;
    return {
      statement: modifierDefinitionToDslStatement(parsed, line, endLine),
      diagnostics: modifierDiagnostics
    };
  }
  if (keyword === dslStatementKeywords.extract || keyword === dslStatementKeywords.transformCopy) {
    const parsed = parseDslExtract(logicalText, keyword);
    return {
      statement: { ...baseFrom(parsed, line, endLine), kind: "extract", declaration: keyword, parts: parsed.parts,
        ...(parsed.layerReference !== undefined ? { layerReference: parsed.layerReference, layerReferenceSpan: parsed.layerReferenceSpan } : {}) },
      diagnostics: parsed.diagnostics.map(item => diagnostic(line, item.message, item.code, project(item.span) ?? undefined,item.presentation))
    };
  }
  if (keyword === dslStatementKeywords.layer) {
    const layerDiagnostics: DslDiagnostic[] = [];
    return {
      statement: parseSourceLayerDeclaration(logicalText, layerDiagnostics, line, endLine, project),
      diagnostics: layerDiagnostics
    };
  }
  if (keyword === dslStatementKeywords.for && /^for\s+@/.test(logicalText)) {
    const parsed = parseModifierProfileBlock(logicalText, opensOnNextLine, [], line);
    const removedProfileSyntax = diagnostic(
      line,
      "style の for @Profile override 構文は nui1 から廃止されました。通常の style プロパティを使用してください。",
      "drawing-profile-syntax-removed",
      project(parsed.profileNameSpan) ?? undefined,
      { key: "diagnostic.drawing-profile-syntax-removed" }
    );
    return {
      statement: modifierProfileBlockToDslStatement(parsed, line, endLine),
      diagnostics: [removedProfileSyntax]
    };
  }
  const exportBlock = /^export\s*\{/.test(logicalText) ? parseDslModuleExportBlock(logicalText, true) : null;
  if (exportBlock) {
    return {
      statement: {
        ...baseFrom({ name: "", nameSpan: null, keywordSpan: { start: 0, end: 6 },
          opensBlock: false, payloadSpans: {}, attrs: [] }, line, endLine),
        kind: "moduleExportBlock",
        // Partial syntax is not authority for dirty Source completion or lowering.
        entries: exportBlock.diagnostics.length ? [] : exportBlock.entries
      },
      diagnostics: exportBlock.diagnostics.map(item => {
        const primary = project(item.span);
        const first = item.firstNameSpan ? project(item.firstNameSpan) : null;
        return {
          ...diagnostic(line, item.message, item.code, primary ?? undefined, item.presentation),
          exactSpanOnly: true,
          ...(first ? { relatedInformation: [{
            message: "First export with this name", physicalSpan: first,
            presentation: { key: "diagnostic.related.first-export" }
          }] } : {})
        };
      })
    };
  }
  if (keyword === dslStatementKeywords.export) {
    const target = splitDslTerms(logicalText)[1]?.text;
    if (target && (target.startsWith("@") || target.includes("::"))) {
      return fromFileReExport(logicalText, line, endLine, project);
    }
    const parsed = parseDslExportStatement(logicalText, { opensBlock: opensOnNextLine });
    if (parsed.kind === "geometry" && parsed.call) {
      return fromCall(parsed.call, line, endLine, project, { exportSpan: parsed.exportSpan });
    }
    if (parsed.kind === "typedDeclaration" && parsed.declaration) {
      return fromDeclaration(parsed.declaration, line, endLine, project);
    }
    if (parsed.kind === "module" && parsed.module) {
      return fromModule(parsed.module, line, endLine, project);
    }
    return {
      diagnostics: parsed.diagnostics.map((item) =>
        diagnostic(line, item.message, item.code, project(item.span) ?? undefined, item.presentation)
      )
    };
  }
  const propertyCandidate =
    !declarationKeywords.has(keyword) &&
    /^[A-Za-z_][A-Za-z0-9_]*\s*:(?!:)/.test(logicalText);
  if (propertyCandidate) {
    const propertyDiagnostics: DslDiagnostic[] = [];
    const parsed = parseModifierProperty(logicalText, propertyDiagnostics, line)!;
    return {
      statement: modifierPropertyToDslStatement(parsed, line, endLine),
      diagnostics: propertyDiagnostics
    };
  }
  if (keyword === "role" || keyword === "view" || keyword === "activeView") {
    return { diagnostics: [diagnostic(
      line,
      `「${keyword}」は廃止されました。Canvas の表示分類には layer と in を使用してください。`,
      "retired-visibility-statement",
      project({ start: 0, end: keyword.length }) ?? undefined,
      { key: "diagnostic.retired-visibility-statement", parameters: { keyword } }
    )] };
  }
  if (callCategoryKeywords.has(keyword) || mutationKeywords.has(keyword)) {
    return fromCall(parseDslCallStatement(logicalText, { opensBlock: opensOnNextLine, stagedAuthoredEndpoint }), line, endLine, project);
  }
  if (settingsKeywords.has(keyword)) {
    return fromSettings(parseDslSettingsStatement(logicalText, { opensBlock: opensOnNextLine }), line, endLine, project);
  }
  if (declarationKeywords.has(keyword)) {
    return fromDeclaration(parseDslTypedDeclarationStatement(logicalText), line, endLine, project);
  }
  if (keyword === "next") {
    return fromNext(parseDslNextStatement(logicalText), line, endLine, project);
  }
  return {
    diagnostics: keyword
      ? [diagnostic(
          line,
          `未対応のDSLキーワードです: ${keyword}`,
          "unknown-dsl-keyword",
          project({ start: 0, end: keyword.length }) ?? undefined
        )]
      : [diagnostic(line, "文はキーワードから始めてください。", "missing-statement-keyword")]
  };
};

type BlockFrame = {
  statementIndex: number;
  kind: "group" | "namespace" | "conditionalGroup" | "forGroup" | "assembly" | "bothSides" | "layout" | "moduleDefinition" | "recordDefinition" | "modifier" | "modifierProfile" | "example";
  branch: "then" | "else";
  line: number;
};

export const blockFrameKind = (statement: DslStatement): BlockFrame["kind"] | null => {
  if (statement.kind === "sewing" && (statement.operation === "assembly" || statement.operation === "bothSides")) return statement.operation;
  if (statement.kind === "example") return "example";
  if (statement.kind === "moduleDefinition") return "moduleDefinition";
  if (statement.kind === "recordDefinition") return "recordDefinition";
  if (statement.kind === "modifierDefinition") return "modifier";
  if (statement.kind === "modifierProfileBlock") return "modifierProfile";
  if (statement.kind === "group") return "group";
  if (statement.kind === "namespace") return "namespace";
  if (statement.kind === "layout") return "layout";
  if (statement.kind === "element") {
    if (statement.type === "conditionalGroup") return "conditionalGroup";
    if (statement.type === "forGroup") return "forGroup";
  }
  if (statement.kind === "transformation") return null;
  return null;
};

const applyBlockStructure = (
  statements: DslStatement[], diagnostics: DslDiagnostic[],
  sourceMap: ReturnType<typeof createLogicalStatementSourceMap>, logicalByRange: ReadonlyMap<number, LogicalStatement>
) => {
  const stack: BlockFrame[] = [];
  let hasExample = false;
  const modulesWithExportBlock = new Set<number>();
  const unassignedReferenceStatementIndexes: number[] = [];
  const enclosingOf = () => {
    const top = stack.at(-1);
    return top ? { statementIndex: top.statementIndex, branch: top.branch } : null;
  };

  statements.forEach((statement, index) => {
    statement.enclosing = enclosingOf();
    if (statement.kind === "next" && !stack.some((frame) => frame.kind === "forGroup")) {
      diagnostics.push(diagnostic(statement.line, "next は statement-for の carry scope 内でのみ使用できます。", "next-outside-for"));
    }
    if (statement.kind === "blockElse") {
      const top = stack.at(-1);
      if (!top || top.kind !== "conditionalGroup" || top.branch !== "then") {
        diagnostics.push(diagnostic(statement.line, "「} else {」は if ブロックの then 部の直後にのみ書けます。", "invalid-else-placement"));
        return;
      }
      top.branch = "else";
      return;
    }
    if (statement.kind === "blockEnd") {
      if (stack.length === 0) {
        diagnostics.push(diagnostic(statement.line, "対応するブロックの開きがない「}」です。", "unmatched-block-end"));
        return;
      }
      stack.pop();
      return;
    }
    const top = stack.at(-1);
    const placementError = sewingPlacementError(statement, top?.kind);
    if (placementError) diagnostics.push(diagnostic(statement.line, placementError, "invalid-sewing-placement", statement.keywordPhysicalSpan ?? undefined));
    if (top?.kind === "recordDefinition") {
      if (statement.kind === "typedDeclaration" && statement.bindingKind === "const" && !statement.exported &&
        statement.valueType?.kind === "number" && statement.attrs.length === 0) {
        const member: Extract<DslStatement, { kind: "recordComputedField" }> = { ...statement, kind: "recordComputedField" };
        statements[index] = member;
        const record = statements[top.statementIndex];
        if (record?.kind === "recordDefinition") addComputedRecordField(record, member, diagnostics);
      } else {
        diagnostics.push(invalidRecordBody(statement.line, statement.keywordPhysicalSpan ?? undefined));
      }
      if (!statement.opensBlock) return;
    }
    const directExampleImport = directRootExampleImportOwner(statements, statement) !== undefined;
    if (statement.kind === "example") {
      if (top) {
        diagnostics.push(diagnostic(statement.line, "example はトップレベルにのみ書けます。", "example-top-level-only"));
      } else if (hasExample) {
        diagnostics.push(diagnostic(statement.line, "example は文書に1つだけ書けます。", "duplicate-example"));
      } else {
        hasExample = true;
      }
    } else if (stack.some((frame) => frame.kind === "example")) {
      const allowed = directExampleImport || statement.kind === "group" || statement.kind === "namespace" || statement.kind === "geometrySet" || statement.kind === "geometrySetApply" || statement.kind === "moduleInstance" ||
        statement.kind === "transformation" || statement.kind === "extract" || statement.kind === "next" ||
        statement.kind === "layerDeclaration" ||
        ((statement.kind === "typedDeclaration" || statement.kind === "element") && !statement.exported);
      if (!allowed) {
        diagnostics.push(diagnostic(statement.line, "example 内ではこの文を使用できません。", "example-invalid-statement"));
      }
    }
    if (statement.kind === "element" && statement.attrs.some(attr => attr.value.includes(UNASSIGNED_GEOMETRY_REFERENCE_TOKEN))) {
      const owner = authoredReferenceSlotOwnerFor(statements, statement);
      const ordinaryScope=authoredReferenceSlotOwnerFor(statements,statement,true);
      const ordinaryOwner = ordinaryScope?.kind === "file" || ordinaryScope?.kind === "example" && !statement.exported && !statement.extractPart;
      const logical = logicalByRange.get(statement.documentRange.from);
      let marked = false;
      for (const attr of statement.attrs) {
        if (logical && (owner?.kind === "file" || owner?.kind === "example")) {
          const marker = coordinateDraftMarkerFor(statement, attr, owner.kind,
            span => physicalSpanForLogicalRange(sourceMap, logical, span));
          if (marker) { attr.structuredReferenceMarkers = [marker]; marked = true; continue; }
        }
        if (!ordinaryOwner) continue;
        const reference = unassignedReferenceForOrdinaryArgument(statement, attr);
        if (reference) { attr.unassignedReference = reference; marked = true; }
        if (!logical) continue;
        const markers = structuredReferenceMarkersFor(logical.logicalText, statement, attr, span => physicalSpanForLogicalRange(sourceMap, logical, span));
        if (markers) { attr.structuredReferenceMarkers = markers; marked = true; }
      }
      if (marked) unassignedReferenceStatementIndexes.push(index);
    }
    const modifierAncestor = stack.some((frame) => frame.kind === "modifier");
    if ((statement.kind === "layout" || statement.kind === "print" || statement.kind === "svg") && statement.enclosing) {
      diagnostics.push(diagnostic(
        statement.line,
        `${statement.kind} は文書のトップレベルにのみ書けます。`,
        "statement-top-level-only",
        undefined,
        { key: "diagnostic.statement-top-level-only", parameters: { keyword: statement.kind } }
      ));
    }
    if (statement.kind === "import" && statement.enclosing && !directExampleImport) {
      diagnostics.push(diagnostic(statement.line, "import は文書のトップレベルまたは example の直下にのみ書けます。",
        "import-top-level-only", statement.keywordPhysicalSpan ?? undefined));
    }
    if (statement.kind === "fileReExport" && statement.enclosing) {
      diagnostics.push(diagnostic(statement.line, "file re-export は文書のトップレベルにのみ書けます。", "file-reexport-top-level-only"));
    }
    if ((statement.kind === "typedDeclaration" || statement.kind === "element") &&
        statement.exported && stack.some(frame => frame.kind === "moduleDefinition")) {
      diagnostics.push({
        ...diagnostic(statement.line,
          "Module 内の宣言に export 修飾子は使用できません。export { 公開名: 内部名 } を使用してください。",
          "module-declaration-export-retired", statement.exportPhysicalSpan ?? undefined),
        exactSpanOnly: true
      });
      // Invalid Source must not publish a member to dirty completion or any other semantic consumer.
      statement.exported = false;
    }
    if (statement.kind === "moduleExportBlock") {
      if (top?.kind !== "moduleDefinition") {
        diagnostics.push(diagnostic(statement.line, "export ブロックは Module 定義の直下にのみ書けます。",
          "module-export-block-scope", statement.keywordPhysicalSpan ?? undefined));
      } else if (modulesWithExportBlock.has(top.statementIndex)) {
        diagnostics.push(diagnostic(statement.line, "Module 内の export ブロックは1つだけです。",
          "module-export-block-duplicate", statement.keywordPhysicalSpan ?? undefined));
      } else {
        modulesWithExportBlock.add(top.statementIndex);
      }
    }
    if (statement.kind === "moduleDefinition" && statement.exported && statement.enclosing) {
      diagnostics.push(diagnostic(statement.line, "export module は文書のトップレベルにのみ書けます。", "module-export-top-level-only"));
    }
    const modifierPropertyInBlock = statement.kind === "modifierProperty" &&
      (top?.kind === "modifier" || top?.kind === "modifierProfile");
    if (statement.kind === "modifierProperty" && !modifierPropertyInBlock) {
      diagnostics.push(diagnostic(statement.line, "style プロパティは style ブロック内にのみ書けます。", "style-property-outside-style"));
    } else if (modifierAncestor && statement.kind === "modifierDefinition") {
      diagnostics.push(diagnostic(statement.line, "style 定義を別のブロック内にネストできません。", "style-nested-definition"));
    } else if (modifierAncestor && statement.kind !== "modifierProperty" && statement.kind !== "modifierProfileBlock") {
      diagnostics.push(diagnostic(statement.line, "style ブロック内には width / lineType / color / fill / fillOpacity / background だけを書けます。", "style-block-invalid-statement"));
    }
    if (
      top?.kind === "layout" &&
      statement.kind !== "place"
    ) {
      diagnostics.push(diagnostic(statement.line, "layout ブロック内には place のみ書けます。", "layout-block-invalid-statement"));
    }
    if (statement.kind === "place" && top?.kind !== "layout") {
      diagnostics.push(diagnostic(statement.line, `${statement.kind} は layout ブロック内にのみ書けます。`, "place-outside-layout"));
    }
    if (statement.opensBlock) {
      const frameKind = blockFrameKind(statement);
      if (!frameKind) {
        diagnostics.push(diagnostic(statement.line, "この文はブロックを開けません。", "statement-block-not-allowed"));
        return;
      }
      stack.push({ statementIndex: index, kind: frameKind, branch: "then", line: statement.line });
    }
  });

  for (const frame of stack) {
    diagnostics.push(diagnostic(frame.line, "ブロックが閉じられていません。「}」で閉じてください。", "unclosed-block"));
  }
  return unassignedReferenceStatementIndexes;
};

const validateModifierPropertySeparators = (
  statements: readonly DslStatement[], adjacentCloseByProperty: ReadonlyMap<number, number>, diagnostics: DslDiagnostic[]
) => {
  for (const [index, statement] of statements.entries()) {
    if (statement.kind !== "modifierProperty" || statement.property.hasTrailingComma) continue;
    const ownerIndex = statement.enclosing?.statementIndex;
    const next = statements[index + 1];
    if (ownerIndex !== undefined && statements[ownerIndex]?.kind === "modifierDefinition" &&
        next?.kind === "blockEnd" && next.enclosing?.statementIndex === ownerIndex &&
        adjacentCloseByProperty.get(statement.documentRange.from) === next.documentRange.from) continue;
    diagnostics.push(diagnostic(statement.line, "style のプロパティには末尾の「,」が必要です。", "style-property-missing-trailing-comma"));
  }
};

const finalizeModifierStatements = (statements: DslStatement[], diagnostics: DslDiagnostic[]) => {
  const definitions = statements.filter(
    (statement): statement is Extract<DslStatement, { kind: "modifierDefinition" }> =>
      statement.kind === "modifierDefinition"
  );
  for (const definition of definitions) {
    const owner = definition.enclosing ? statements[definition.enclosing.statementIndex] : undefined;
    if (owner && owner.kind !== "group" && owner.kind !== "namespace" && owner.kind !== "moduleDefinition" && owner.kind !== "modifierDefinition") {
      diagnostics.push(diagnostic(definition.line, "style 定義は文書ルート、group body、module body にだけ書けます。", "style-declaration-invalid-scope"));
    }
    const definitionIndex = statements.indexOf(definition);
    const properties = statements
      .filter((statement): statement is Extract<DslStatement, { kind: "modifierProperty" }> =>
        statement.kind === "modifierProperty" && statement.enclosing?.statementIndex === definitionIndex
      )
      .map((statement) => statement.property);
    definition.properties = properties;
    let parent = owner;
    while (parent?.kind === "group" || parent?.kind === "namespace") {
      parent = parent.enclosing ? statements[parent.enclosing.statementIndex] : undefined;
    }
    const isModuleStyleCoalesce = (key: string, value: string) =>
      parent?.kind === "moduleDefinition" && modifierOptionalPaintCoalesce(key, value);
    const propertiesByKey = new Map<string, DslModifierProperty[]>();
    for (const property of properties) {
      const sameKey = propertiesByKey.get(property.key) ?? [];
      sameKey.push(property);
      propertiesByKey.set(property.key, sameKey);
    }
    for (const [key, sameKey] of propertiesByKey) {
      if (sameKey.length > 1) {
        diagnostics.push(diagnostic(
          definition.line,
          `style の ${key} プロパティは1つだけ指定できます。`,
          "style-duplicate-property",
          undefined,
          { key: "diagnostic.style-duplicate-property", parameters: { property: key } }
        ));
      }
    }
    const supportedPropertyKeys = new Set(["visible", "width", "lineType", "color", "fill", "fillOpacity", "background"]);
    if (properties.some((property) => !supportedPropertyKeys.has(property.key))) {
      for (const property of properties.filter((item) => !supportedPropertyKeys.has(item.key))) {
        diagnostics.push(diagnostic(
          definition.line,
          `style に未知のプロパティ「${property.key}」があります。`,
          "style-unknown-property",
          undefined,
          { key: "diagnostic.style-unknown-property", parameters: { property: property.key } }
        ));
      }
    }
    const visibleProperties = propertiesByKey.get("visible") ?? [];
    const widthProperties = propertiesByKey.get("width") ?? [];
    const lineTypeProperties = propertiesByKey.get("lineType") ?? [];
    const colorProperties = propertiesByKey.get("color") ?? [];
    const fillProperties = propertiesByKey.get("fill") ?? [];
    const fillOpacityProperties = propertiesByKey.get("fillOpacity") ?? [];
    const backgroundProperties = propertiesByKey.get("background") ?? [];
    if (visibleProperties.length === 0 && widthProperties.length === 0 && lineTypeProperties.length === 0 && colorProperties.length === 0 && fillProperties.length === 0 && fillOpacityProperties.length === 0 && backgroundProperties.length === 0) {
      diagnostics.push(diagnostic(definition.line, "style には width / lineType / color / fill / fillOpacity / background のいずれかが必要です。", "style-empty"));
    }
    definition.visible = visibleProperties[0] ? parseModifierVisible(visibleProperties[0].value, diagnostics, definition.line) : null;
    definition.widthPx = widthProperties[0] && !modifierConstReference("width", widthProperties[0].value)
      ? parseModifierWidth(widthProperties[0].value, diagnostics, definition.line) : null;
    definition.lineType = lineTypeProperties[0] ? parseModifierLineType(lineTypeProperties[0].value, diagnostics, definition.line) : null;
    definition.color = colorProperties[0] && !modifierConstReference("color", colorProperties[0].value) &&
      !modifierPublicColorReference("color", colorProperties[0].value, true) &&
      !modifierStylePaintRead("color", colorProperties[0].value) &&
      !isModuleStyleCoalesce("color", colorProperties[0].value)
      ? parseModifierColor(colorProperties[0].value, diagnostics, definition.line) : null;
    definition.fill = fillProperties[0] && !modifierConstReference("fill", fillProperties[0].value) &&
      !modifierPublicColorReference("fill", fillProperties[0].value, true) &&
      !modifierStylePaintRead("fill", fillProperties[0].value) &&
      !isModuleStyleCoalesce("fill", fillProperties[0].value)
      ? parseModifierFill("fill", fillProperties[0].value, diagnostics, definition.line) : null;
    definition.background = backgroundProperties[0] && !modifierAutoContrastCall("background", backgroundProperties[0].value) &&
      !modifierConstReference("background", backgroundProperties[0].value) &&
      !modifierPublicColorReference("background", backgroundProperties[0].value, true)
      ? parseModifierFill("background", backgroundProperties[0].value, diagnostics, definition.line) : null;
    definition.fillOpacity = fillOpacityProperties[0] && !modifierConstReference("fillOpacity", fillOpacityProperties[0].value)
      ? parseModifierFillOpacity(fillOpacityProperties[0].value, diagnostics, definition.line) : null;
  }
};

const reportDuplicateNames = (statements: DslStatement[], diagnostics: DslDiagnostic[]) => {
  const seen = new Map<string, { line: number; hasBareName: boolean; ids: Set<string> }>();
  for (const [statementIndex, statement] of statements.entries()) {
    if (!isCompilableDslStatement(statements, statementIndex)) continue;
    if (!isElementDslStatement(statement) || !statement.name) continue;
    const scope = statement.enclosing
      ? `block:${statement.enclosing.statementIndex}`
      : `parent:${attrValue(statement.attrs, "parent") ?? ""}`;
    const key = `${scope}\0${statement.name}`;
    const id = attrValue(statement.attrs, "id");
    const entry = seen.get(key);
    if (!entry) {
      seen.set(key, { line: statement.line, hasBareName: !id, ids: new Set(id ? [id] : []) });
      continue;
    }
    if (!id || entry.hasBareName) {
      diagnostics.push(
        diagnostic(
          statement.line,
          `同名の要素が同じスコープにあります: ${statement.name}(行 ${entry.line} と重複)`,
          "duplicate-element-name",
          undefined,
          { key: "diagnostic.duplicate-element-name", parameters: { name: statement.name, previousLine: entry.line } }
        )
      );
    }
    entry.hasBareName ||= !id;
    if (id) entry.ids.add(id);
  }
};

const decorateStatement = (statement: DslStatement, logical: LogicalStatement, sourceMap: ReturnType<typeof createLogicalStatementSourceMap>) => {
  statement.sourceRevision = sourceMap.sourceRevision;
  statement.documentRange = logical.range;
  statement.physicalSpan = physicalSpanForStatement(logical);
  const project = (span: DslSpan) => physicalSpanForLogicalRange(sourceMap, logical, span);
  // Keep logical spans for parser/serializer compatibility while making
  // all source projections use the map-owned physical spans.
  for (const attr of statement.attrs) {
    const physical = project({ start: attr.valueStart, end: attr.valueEnd });
    if (physical) Object.assign(attr, { physicalSpan: physical });
  }
  Object.assign(statement, {
    namePhysicalSpan: statement.nameSpan ? project(statement.nameSpan) : null,
    keywordPhysicalSpan: project(statement.keywordSpan),
    payloadPhysicalSpans: Object.fromEntries(Object.entries(statement.payloadSpans).map(([key, span]) => [key, project(span)]))
  });
  if (statement.kind === "sewing") {
    for (const member of statement.members) member.namePhysicalSpan = project(member.nameSpan);
  }
  if (statement.kind === "moduleExportBlock") {
    statement.entries = statement.entries.map(entry => ({
      ...entry, namePhysicalSpan: project(entry.nameSpan), targetPhysicalSpan: project(entry.targetSpan),
      ...(entry.optionalMarkerSpan ? { optionalMarkerPhysicalSpan: project(entry.optionalMarkerSpan) } : {}),
      ...(entry.directConstSpan ? { directConstPhysicalSpan: project(entry.directConstSpan) } : {}),
      ...(entry.publicLayerKeywordSpan ? { publicLayerKeywordPhysicalSpan: project(entry.publicLayerKeywordSpan) } : {}),
      ...(entry.layerKeywordSpan ? { layerKeywordPhysicalSpan: project(entry.layerKeywordSpan) } : {}),
      targetSegmentPhysicalSpans: entry.targetSegments.map(segment => project(segment))
    }));
  }
  const projectSetSelector=(selector:DslGeometrySetSelector):DslGeometrySetSelector=>{
    const absolute = (span: DslSpan) => ({ start:selector.span.start+span.start, end:selector.span.start+span.end });
    const path = readDslReferencePathSegments(selector.reference.pathText);
    return { ...selector, physicalSpan:project(selector.span), pathPhysicalSpan:project(absolute(selector.reference.pathRange)),
      segmentPhysicalSpans: path.kind==="valid" ? path.segments.map(segment=>project(absolute(segment))) : []
    };
  };
  if(statement.kind==="geometrySet")statement.selectors=statement.selectors.map(projectSetSelector);
  if(statement.kind==="geometrySetApply"){
    statement.target=projectSetSelector(statement.target);
    statement.attributes=statement.attributes.map(attribute=>({...attribute,selector:projectSetSelector(attribute.selector)}));
  }
  if (statement.kind === "example" && statement.modifierNameSpans) {
    statement.modifierNamePhysicalSpans = statement.modifierNameSpans.map(span => project(span));
  }
  if (statement.kind === "element" || statement.kind === "group" || statement.kind === "namespace" || statement.kind === "extract" || statement.kind === "moduleInstance") {
    if (statement.kind === "element") {
      statement.exportPhysicalSpan = statement.exportSpan ? project(statement.exportSpan) : null;
      statement.layerReferencePhysicalSpan = statement.layerReferenceSpan ? project(statement.layerReferenceSpan) : null;
      if (statement.forSourceSpan) statement.forSourcePhysicalSpan = project(statement.forSourceSpan);
      for (const carry of statement.forCarries ?? []) {
        carry.namePhysicalSpan = project(carry.nameSpan);
        carry.typePhysicalSpan = project(carry.typeSpan);
        carry.initializerPhysicalSpan = project(carry.initializerSpan);
      }
    }
    if (statement.kind === "group" || statement.kind === "extract" || statement.kind === "moduleInstance") {
      statement.layerReferencePhysicalSpan = statement.layerReferenceSpan ? project(statement.layerReferenceSpan) : null;
    }
    statement.modifierNamePhysicalSpans = (statement.modifierNameSpans ?? []).map((span) => project(span));
    if (statement.kind === "extract") {
      for (const part of statement.parts) {
        part.modifierNamePhysicalSpans = part.modifierNameSpans.map((span) => project(span));
      }
    }
    if (statement.kind === "moduleInstance") {
      statement.moduleNamePhysicalSpan = statement.moduleNameSpan ? project(statement.moduleNameSpan) : null;
      for (const option of statement.options) {
        option.namePhysicalSpan = option.nameSpan ? project(option.nameSpan) : null;
        option.valuePhysicalSpan = project(option.valueSpan);
      }
      for (const argument of statement.arguments) {
        argument.labelPhysicalSpan = argument.labelSpan ? project(argument.labelSpan) : null;
        argument.valuePhysicalSpan = project(argument.valueSpan);
      }
    }
  } else if (statement.kind === "transformation") {
    statement.targetPhysicalSpans = statement.targets.map((target) => project(target.span));
    statement.stageNamePhysicalSpan = statement.stageNameSpan ? project(statement.stageNameSpan) : null;
  } else if (statement.kind === "moduleDefinition") {
    statement.exportPhysicalSpan = statement.exportSpan ? project(statement.exportSpan) : null;
    for (const parameter of statement.parameters) {
      parameter.namePhysicalSpan = parameter.nameSpan ? project(parameter.nameSpan) : null;
      parameter.typePhysicalSpan = parameter.typeSpan ? project(parameter.typeSpan) : null;
      parameter.defaultPhysicalSpan = parameter.defaultSpan ? project(parameter.defaultSpan) : null;
    }
  } else if (statement.kind === "modifierProperty") {
    statement.property.keyPhysicalSpan = project(statement.property.keySpan);
    statement.property.valuePhysicalSpan = project(statement.property.valueSpan);
  } else if (statement.kind === "modifierProfileBlock") {
    statement.profileNamePhysicalSpan = project(statement.profileNameSpan);
    for (const property of statement.properties) {
      property.keyPhysicalSpan = project(property.keySpan);
      property.valuePhysicalSpan = project(property.valueSpan);
    }
  } else if (statement.kind === "modifierDefinition") {
    for (const property of statement.properties) {
      property.keyPhysicalSpan = project(property.keySpan);
      property.valuePhysicalSpan = project(property.valueSpan);
    }
  } else if (statement.kind === "recordDefinition") {
    statement.exportPhysicalSpan = statement.exportSpan ? project(statement.exportSpan) : null;
    for (const computed of statement.computedFields ?? []) {
      computed.sourceRevision = statement.sourceRevision;
      computed.documentRange = statement.documentRange;
      computed.physicalSpan = computed.keywordPhysicalSpan ?? statement.physicalSpan;
    }
    statement.fields = statement.fields.map(field => ({
      ...field,
      namePhysicalSpan: project(field.nameSpan),
      typePhysicalSpan: field.typeSpan ? project(field.typeSpan) : null,
      ...(field.defaultInitializer ? { defaultInitializer: {
        ...field.defaultInitializer, physicalSpan: project(field.defaultInitializer.span)
      } } : {})
    }));
  } else if (statement.kind === "typedDeclaration") {
    if (statement.modifierNameSpans) {
      statement.modifierNamePhysicalSpans = statement.modifierNameSpans.map(span => project(span));
    }
    statement.layerReferencePhysicalSpan = statement.layerReferenceSpan ? project(statement.layerReferenceSpan) : null;
    statement.exportPhysicalSpan = statement.exportSpan ? project(statement.exportSpan) : null;
  } else if (statement.kind === "next") {
    statement.expressionPhysicalSpan = project(statement.expressionSpan);
  }
  return statement;
};

const decorateDiagnostic = (
  item: DslDiagnostic,
  sourceMap: ReturnType<typeof createLogicalStatementSourceMap>
): DslDiagnostic => {
  // An already-set physicalSpan (e.g. an exact arg-token span attached at the
  // raw-arg validation stage) is more precise than the whole-statement span
  // this function otherwise falls back to; never overwrite it.
  if (item.physicalSpan) return { ...item, sourceRevision: sourceMap.sourceRevision };
  const logical = sourceMap.statements.find((statement) => statement.range.startLine === item.line);
  return { ...item, sourceRevision: sourceMap.sourceRevision, ...(logical ? { physicalSpan: physicalSpanForStatement(logical) } : {}) };
};

export const parseDslSnapshot = (snapshot: SourceSnapshot, stagedAuthoredEndpoint?: true): ParseDslResult => {
  const statements: DslStatement[] = [];
  const diagnostics: DslDiagnostic[] = [];
  const sourceMap = createLogicalStatementSourceMap(snapshot, stagedAuthoredEndpoint);
  let sewingProjection: ReturnType<typeof createNuiDiagnosticSourceProjection> | undefined;
  const checkDeclarationNameAt = (logical: LogicalStatement, line: number,
    existing: readonly DslDiagnostic[], nameSpan: DslSpan | null) => {
    const project = (span: DslSpan) => physicalSpanForLogicalRange(sourceMap, logical, span);
    if (!nameSpan) return;
    const rawName = logical.logicalText.slice(nameSpan.start, nameSpan.end);
    if (rawName === "module") {
      diagnostics.push({
        ...diagnostic(line, "「module」は予約語です。宣言名を変更してください。", "reserved-module-identifier", project(nameSpan) ?? undefined),
        exactSpanOnly: true
      });
    } else if (/^['"]/.test(rawName)) {
      const physicalSpan = project(nameSpan) ?? undefined;
      if (physicalSpan && existing.some(item =>
        item.code === "quoted-identifier-not-allowed" &&
        item.physicalSpan?.segments[0]?.from === physicalSpan.segments[0]?.from &&
        item.physicalSpan?.segments.at(-1)?.to === physicalSpan.segments.at(-1)?.to
      )) return;
      diagnostics.push(diagnostic(line, "宣言名に引用符は使えません。", "quoted-identifier-not-allowed", physicalSpan));
    } else if (rawName.includes("@")) {
      diagnostics.push(diagnostic(line, "宣言名に「@」は使えません。", "marked-identifier-not-allowed", project(nameSpan) ?? undefined));
    } else if ([...rawName].some(isDslSymbolicOperatorChar)) {
      diagnostics.push(diagnostic(line, "宣言名に演算子は使えません。", "operator-in-identifier", project(nameSpan) ?? undefined));
    }
  };
  if (sourceMap.unterminatedBlockComment) {
    diagnostics.push({
      ...diagnostic(
        sourceMap.unterminatedBlockComment.line,
        "ブロックコメントが閉じられていません。「*/」で閉じてください。",
        "unterminated-block-comment"
      ),
      column: sourceMap.unterminatedBlockComment.column
    });
  }
  // Built once per parse, from the same loop that already visits every
  // LogicalStatement - never re-scanned per diagnostic. This is the only
  // lookup a later exact-span diagnostic projection needs: statement's own
  // documentRange.from -> the LogicalStatement physicalSpanForLogicalRange
  // requires, with no `sourceMap.statements.find(...)` per issue.
  const logicalStatementByRangeFrom = new Map<number, LogicalStatement>();
  // Record raw statement adjacency as well as parsed block ownership. Invalid
  // statements or bare opening tokens may not produce a parsed statement.
  const adjacentCloseByProperty = new Map<number, number>();
  for (const line of sourceMap.invalidContinuationLines) {
    // Same UNCLOSED_CALL_CODE as dslCallParser.ts's own "closing `)` not
    // found" diagnostic - this is the multi-line-join layer's version of the
    // same fail-closed condition when a call cannot safely reach its matching
    // closer before EOF or another containment boundary. A single-line probe
    // parse (dslLineElementStatement) reaches this branch whenever the probed
    // text's own call is unclosed at end-of-text; full-document severity is
    // unaffected either way.
    diagnostics.push(diagnostic(line, "呼び出しの「(」が閉じられていません。同じ文の中で「)」で閉じてください。", UNCLOSED_CALL_CODE));
  }
  for (let index = 0; index < sourceMap.statements.length; index += 1) {
    const logical = sourceMap.statements[index];
    logicalStatementByRangeFrom.set(logical.range.from, logical);
    if (logical.structural === "open") continue;
    if (logical.structural === "close") {
      statements.push(decorateStatement(structuralStatement(logical, "blockEnd"), logical, sourceMap));
      continue;
    }
    if (logical.structural === "else") {
      statements.push(decorateStatement(structuralStatement(logical, "blockElse"), logical, sourceMap));
      continue;
    }
    if(logical.unterminatedTemplateHole){
      const {line,offset}=logical.unterminatedTemplateHole;
      // Use the same tolerant authored-call parser as the complete statement
      // path: ordinary strings have no interpolation semantics even when their
      // bytes look like an opening template hole.
      const project = (span: DslSpan) => physicalSpanForLogicalRange(sourceMap, logical, span);
      const partial=parseLine(logical.logicalText,logical.range.startLine,logical.range.endLine,false,project,stagedAuthoredEndpoint).statement;
      const text=partial?.kind==="element"&&partial.construction==="label"?partial.attrs.find(attr=>attr.key==="text"):undefined;
      const textOwnsHole=!!text&&!!project({start:text.valueStart,end:text.valueEnd})?.segments.some(segment=>offset>=segment.from&&offset<segment.to);
      if(textOwnsHole){
        diagnostics.push({...diagnostic(line,"テキスト補間の「}」が閉じられていません。","unterminated-interpolation",{
          segments:[{from:offset,to:offset+2}],sourceRevision:sourceMap.sourceRevision
        }),exactSpanOnly:true,column:offset-sourceMap.source.lastIndexOf("\n",offset-1)});
      }else{
        const lineEnd=sourceMap.source.indexOf("\n",offset);
        const breakOffset=lineEnd<0?logical.range.to:lineEnd;
        diagnostics.push({...diagnostic(line,"文字列リテラル中にソースの改行を含めることはできません。","physical-newline-in-string",{
          segments:[{from:breakOffset,to:breakOffset+1}],sourceRevision:sourceMap.sourceRevision
        }),column:sourceMap.lexicalLines[line-1]!.text.length+1});
      }
      continue;
    }
    if (logical.physicalNewlineInString) {
      const { line, offset } = logical.physicalNewlineInString;
      diagnostics.push({
        ...diagnostic(line, "文字列リテラル中にソースの改行を含めることはできません。", "physical-newline-in-string", {
          segments: [{ from: offset, to: offset + 1 }],
          sourceRevision: sourceMap.sourceRevision
        }),
        column: sourceMap.lexicalLines[line - 1]!.text.length + 1
      });
      continue;
    }
    if (!logical.logicalText.trim()) continue;
    // A multi-line block header is followed by its own structural opening line.
    // An inline `{` at the header's own end is
    // recognized by the P3/P4 parsers themselves from the logical text.
    const next = sourceMap.statements[index + 1];
    const opensOnNextLine = next?.structural === "open";
    const project = (span: DslSpan) => physicalSpanForLogicalRange(sourceMap, logical, span);
    const authored = /^export\s*\{/.test(logical.logicalText)
      ? logicalTextWithPhysicalNewlines(sourceMap.source, logical) : logical.logicalText;
    const diagnosticStart = diagnostics.length;
    const parsed = parseLine(authored, logical.range.startLine, logical.range.endLine, opensOnNextLine, project, stagedAuthoredEndpoint);
    if(logical.templateHoleLineBreaks?.length){
      const text=parsed.statement?.kind==="element"&&parsed.statement.construction==="label"
        ?parsed.statement.attrs.find(attr=>attr.key==="text"):undefined;
      const template=text?scanLabelTextTemplate(logical.logicalText,{start:text.valueStart,end:text.valueEnd}):null;
      if(!text||(template?.kind!=="error"&&!templateLineBreaksWithinHoles(template,logical.templateHoleLineBreaks.map(row=>row.logicalOffset)))){
        const {line,offset}=logical.templateHoleLineBreaks[0]!;
        diagnostics.push({...diagnostic(line,"文字列リテラル中にソースの改行を含めることはできません。","physical-newline-in-string",{
          segments:[{from:offset,to:offset+1}],sourceRevision:sourceMap.sourceRevision
        }),column:sourceMap.lexicalLines[line-1]!.text.length+1});
        continue;
      }
    }
    if (logical.logicalText.includes("module::")) {
      // The same quote-aware scanner used by argument parsing admits exact
      // retired reference prefixes, not strings, comments or substrings of names.
      const retired = (offset:number) => {
        const raw=logical.logicalText;
        if(!raw.startsWith("module::",offset) ||
            offset>0&&isBareDslIdentifierChar(raw[offset-1]!) ||
            raw.slice(Math.max(0,offset-2),offset)==="::") return;
        const span=project({start:offset,end:offset+"module::".length});
        if(!span||parsed.diagnostics.some(d=>d.code==="namespace-module-root-retired"&&
            d.physicalSpan?.segments[0]?.from===span.segments[0]?.from))return;
        const from=span.segments[0]?.from;
        const line=from===undefined?logical.range.startLine:logical.range.startLine+
          (sourceMap.source.slice(logical.range.from,from).match(/\n/g)?.length??0);
        diagnostics.push({...diagnostic(line,"module:: は廃止されました。定義ルートの :: を使用してください。","namespace-module-root-retired",span),exactSpanOnly:true});
      };
      scanDslNesting(logical.logicalText,undefined,retired);
      const text=parsed.statement?.kind==="element"&&parsed.statement.construction==="label"
        ?parsed.statement.attrs.find(attr=>attr.key==="text"):undefined;
      if(text){
        const template=scanLabelTextTemplate(logical.logicalText,{start:text.valueStart,end:text.valueEnd});
        if(template&&template.kind!=="error")for(const part of template.segments){
          if(part.kind==="hole")scanDslNesting(logical.logicalText,part.contentSpan,retired);
        }
      }
    }
    if (parsed.statement) {
      const statement = decorateStatement(parsed.statement, logical, sourceMap);
      reportRetiredActivityGates(statement, logical, sourceMap, diagnostics);
      if (statement.kind === "group") {
        diagnostics.push({
          ...diagnostic(statement.line, "group ブロックは廃止されました。名前空間には namespace、図形の集合には group Name = Namespace::* または参照配列を使用してください。", "namespace-group-block-retired", statement.keywordPhysicalSpan ?? undefined),
          exactSpanOnly: true
        });
      }
      if (statement.kind === "modifierProperty" && !statement.property.hasTrailingComma) {
        let nextIndex = index + 1;
        let nextCode = sourceMap.statements[nextIndex];
        while (nextCode && !nextCode.structural && !nextCode.logicalText.trim() && !nextCode.physicalNewlineInString) {
          nextCode = sourceMap.statements[++nextIndex];
        }
        if (nextCode?.structural === "close") {
          adjacentCloseByProperty.set(statement.documentRange.from, nextCode.range.from);
        }
      }
      if (opensOnNextLine) statement.openBraceLine = next!.range.startLine;
      const checkDeclarationName = (span: DslSpan | null) => checkDeclarationNameAt(logical, statement.line, parsed.diagnostics, span);
      if (statement.kind !== "next") checkDeclarationName(statement.nameSpan);
      switch (statement.kind) {
        case "import":
          if (statement.aliasSpan !== statement.nameSpan &&
              (statement.aliasSpan.start !== statement.nameSpan?.start || statement.aliasSpan.end !== statement.nameSpan.end)) {
            checkDeclarationName(statement.aliasSpan);
          }
          break;
        case "moduleDefinition":
          for (const parameter of statement.parameters) {
            checkDeclarationName(parameter.nameSpan);
            for (const optionSpan of parameter.choiceOptionSpans) checkDeclarationName(optionSpan);
          }
          break;
        case "recordDefinition":
          for (const field of statement.fields) {
            checkDeclarationName(field.nameSpan);
            for (const optionSpan of field.choiceOptionSpans) checkDeclarationName(optionSpan);
          }
          // Inline computed members are stored on this statement, not traversed
          // as independent lines. Their name spans are already offset to it.
          for (const field of statement.computedFields ?? []) checkDeclarationName(field.nameSpan);
          break;
        case "typedDeclaration":
          for (const optionSpan of statement.choiceOptionSpans) checkDeclarationName(optionSpan);
          break;
        case "sewing":
          for (const member of statement.members) checkDeclarationName(member.nameSpan);
          break;
        case "moduleExportBlock":
          for (const entry of statement.entries) checkDeclarationName(entry.nameSpan);
          break;
        case "element":
          if (statement.type === "forGroup") checkDeclarationName(statement.payloadSpans.variable ?? null);
          for (const carry of statement.forCarries ?? []) {
            checkDeclarationName(carry.nameSpan);
            for (const optionSpan of carry.choiceOptionSpans) checkDeclarationName(optionSpan);
          }
          break;
        case "transformation":
          checkDeclarationName(statement.stageNameSpan);
          break;
      }
      const declarationIndex = statements.length;
      statements.push(statement);
      if (statement.kind === "extract") {
        for (const part of statement.parts) {
          checkDeclarationName(part.nameSpan);
          part.namePhysicalSpan = part.nameSpan ? project(part.nameSpan) : null;
          part.colonPhysicalSpan = project(part.colonSpan);
          if (part.kind === "interval") {
            part.leftPhysicalSpan = project(part.leftSpan);
            part.rightPhysicalSpan = project(part.rightSpan);
            part.intervalPhysicalSpan = project(part.intervalSpan);
          } else {
            part.sourcePhysicalSpan = project(part.sourceSpan);
          }
        }
        statement.layerReferencePhysicalSpan = statement.layerReferenceSpan ? project(statement.layerReferenceSpan) : null;
        statements.push(...extractMemberStatements(statement, declarationIndex).map(member => decorateStatement(member, logical, sourceMap)));
      }
    }
    diagnostics.push(...parsed.diagnostics);
    if (parsed.statement?.kind === "sewing") {
      for (let i = diagnosticStart; i < diagnostics.length; i++) {
        const item = diagnostics[i];
        const segment = item.physicalSpan?.segments[0];
        if (!segment) continue;
        sewingProjection ??= createNuiDiagnosticSourceProjection(sourceMap.source);
        const position = sewingProjection.fromOffsets(segment)?.start;
        if (position) {
          item.line = position.line + 1;
          item.column = position.character + 1;
        }
      }
    }
  }
  // Treat direct declarations as ordinary lexical siblings of the table.
  // Confirm physical scope first, so a dirty or duplicate table cannot
  // manufacture declarations in the surrounding lexical namespace.
  if (statements.some(statement => statement.kind === "moduleExportBlock" && statement.entries.some(entry => entry.directConstSpan))) {
    const frames: number[] = [];
    const tablesByOwner = new Map<number, number[]>();
    const tableOwners = new Map<number, number>();
    statements.forEach((statement, index) => {
      if (statement.kind === "blockEnd") {
        frames.pop();
        return;
      }
      const top = frames.at(-1);
      if (statement.kind === "moduleExportBlock" && top !== undefined && statements[top]?.kind === "moduleDefinition") {
        const existing = tablesByOwner.get(top) ?? [];
        existing.push(index);
        tablesByOwner.set(top, existing);
        tableOwners.set(index, top);
      }
      if (statement.opensBlock && blockFrameKind(statement)) frames.push(index);
    });
    const projected: DslStatement[] = [];
    const oldToNew = new Map<number, number>();
    for (const [index, statement] of statements.entries()) {
      if (statement.kind === "moduleExportBlock" && statement.entries.some(entry => entry.directConstSpan)) {
        const owner = tableOwners.get(index);
        const table = logicalStatementByRangeFrom.get(statement.documentRange.from);
        if (owner === undefined || tablesByOwner.get(owner)?.length !== 1 || !table) {
          statement.entries = [];
        } else {
          const local: DslStatement[] = [];
          const substatements: LogicalStatement[] = [];
          for (const entry of statement.entries) {
            if (!entry.directConstSpan) continue;
            const sub = logicalSubstatement(sourceMap, table, entry.directConstSpan);
            if (!sub) break;
            const parsed = parseDslTypedDeclarationStatement(sub.logicalText);
            if (!parsed.statement || parsed.diagnostics.length) break;
            const decl = declarationStatementToDslStatement(parsed.statement, sub.range.startLine, sub.range.endLine);
            if (decl.kind !== "typedDeclaration") break;
            // The public/const name is already checked on the table entry.
            // Its option declarations belong to the projected logical substatement.
            for (const optionSpan of decl.choiceOptionSpans) checkDeclarationNameAt(sub, decl.line, [], optionSpan);
            decl.directModuleExportConst = true;
            local.push(decorateStatement(decl, sub, sourceMap));
            substatements.push(sub);
          }
          if (local.length === statement.entries.filter(entry => entry.directConstSpan).length) {
            for (const sub of substatements) logicalStatementByRangeFrom.set(sub.range.from, sub);
            projected.push(...local);
          } else {
            statement.entries = [];
            diagnostics.push(diagnostic(statement.line, "公開 const の範囲を解決できません。",
              "module-export-entry-invalid", statement.keywordPhysicalSpan ?? undefined));
          }
        }
      }
      oldToNew.set(index, projected.length);
      projected.push(statement);
    }
    for (const statement of projected) if (statement.kind === "element" && statement.extractPart) {
      statement.extractPart = { ...statement.extractPart, declarationIndex: oldToNew.get(statement.extractPart.declarationIndex)! };
    }
    statements.splice(0, statements.length, ...projected);
  }
  const unassignedReferenceStatementIndexes = applyBlockStructure(statements, diagnostics, sourceMap, logicalStatementByRangeFrom);
  for (const statement of statements) if (statement.kind === "element" && statement.extractPart) {
    statement.enclosing = { statementIndex: statement.extractPart.declarationIndex, branch: "then" };
  }
  validateModifierPropertySeparators(statements, adjacentCloseByProperty, diagnostics);
  classifyCopyMembers(statements, true);
  finalizeModifierStatements(statements, diagnostics);
  reportDuplicateNames(statements, diagnostics);
  return {
    statements,
    namespaceTransition:true,
    ...(unassignedReferenceStatementIndexes.length ? { unassignedReferenceStatementIndexes } : {}),
    diagnostics: diagnostics.map((item) => decorateDiagnostic(item, sourceMap)),
    sourceRevision: snapshot.sourceRevision,
    sourceMap,
    logicalStatementByRangeFrom
  };
};

/** Compatibility/test wrapper. Product callers must provide their source snapshot. */
export const parseDsl = (source: string): ParseDslResult =>
  parseDslSnapshot({ normalizedSource: source.replace(/\r\n/g, "\n"), sourceRevision: 0 });

/**
 * Returns the parser-owned lexical group scope immediately before `line`.
 * Completion uses this against the live editor buffer, including blank lines,
 * instead of projecting scope from a previous compiled document.
 */
export const dslScopeBeforeParsedLine = (parsed: ParseDslResult, line: number) => {
  const stack: BlockFrame[] = [];
  for (const [statementIndex, statement] of parsed.statements.entries()) {
    if (statement.line >= line) break;
    if (statement.kind === "blockElse") {
      const top = stack.at(-1);
      if (top?.kind === "conditionalGroup" && top.branch === "then") top.branch = "else";
      continue;
    }
    if (statement.kind === "blockEnd") {
      stack.pop();
      continue;
    }
    if (!statement.opensBlock) continue;
    const kind = blockFrameKind(statement);
    if (kind) stack.push({ statementIndex, kind, branch: "then", line: statement.line });
  }
  const top = stack.at(-1);
  return top ? { statementIndex: top.statementIndex, branch: top.branch } : null;
};

export const dslScopeBeforeLine = (source: string, line: number) =>
  dslScopeBeforeParsedLine(parseDsl(source), line);
