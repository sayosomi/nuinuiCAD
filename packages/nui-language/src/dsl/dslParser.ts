import type { DslDiagnostic, DslSpan, DslStatement, ParseDslResult } from "./dslTypes";
import {
  physicalSpanForLogicalRange,
  physicalSpanForStatement,
  type DslPhysicalSpan,
  type LogicalStatement,
  type SourceSnapshot
} from "./logicalStatementSourceMap";
import {
  parseDslRecordDefinitionStatement,
  type DslRecordDefinitionStatement,
  type DslRecordParseResult
} from "./dslRecordParser";
import { annotateGeometryArraySourceTypes } from "./geometryArraySourceAnnotations";
import { dslRequiredValueTypeOf, nominalRecordTypeOfDslValueType } from "./dslValueTypes";
import { enclosingExampleIndex } from "./exampleSourceProjection";
import * as core from "./dslParserCore";

export {
  blockFrameKind,
  dslScopeBeforeParsedLine,
  dslStatementKeywordCompletions,
  dslStatementKeywords
} from "./dslParserCore";

const recordHead = /^(?:export\s+)?record(?:\s|$)/;

/** Error-bearing transformation drafts can retain Source authoring metadata.
 * This does not make the document valid or relax the final evaluation gate. */
export const isTransformationAuthoringDiagnostic = (
  diagnostic: DslDiagnostic,
  statements: readonly DslStatement[]
): boolean => ["malformed-transformation-target", "missing-transformation-call-open", "missing-construction-argument"]
  .includes(diagnostic.code ?? "") && statements.some((statement) =>
    statement.kind === "transformation" && diagnostic.line >= statement.line && diagnostic.line <= statement.endLine
  );

const recordStatementToDslStatement = (
  parsed: DslRecordDefinitionStatement,
  logical: LogicalStatement,
  sourceRevision: number,
  project: (span: DslSpan) => DslPhysicalSpan | null
): Extract<DslStatement, { kind: "recordDefinition" }> => ({
  line: logical.range.startLine,
  endLine: logical.range.endLine,
  name: parsed.name,
  nameSpan: parsed.nameSpan,
  keywordSpan: parsed.keywordSpan,
  opensBlock: false,
  payloadSpans: parsed.payloadSpans,
  enclosing: null,
  attrs: [],
  sourceRevision,
  documentRange: logical.range,
  physicalSpan: physicalSpanForStatement(logical),
  namePhysicalSpan: parsed.nameSpan ? project(parsed.nameSpan) : null,
  keywordPhysicalSpan: project(parsed.keywordSpan),
  payloadPhysicalSpans: Object.fromEntries(
    Object.entries(parsed.payloadSpans).map(([key, span]) => [key, project(span)])
  ),
  kind: "recordDefinition",
  exported: parsed.exported,
  exportSpan: parsed.exportSpan,
  exportPhysicalSpan: parsed.exportSpan ? project(parsed.exportSpan) : null,
  fields: parsed.fields.map((field) => ({
    ...field,
    namePhysicalSpan: project(field.nameSpan),
    typePhysicalSpan: field.typeSpan ? project(field.typeSpan) : null,
    ...(field.defaultInitializer ? {
      defaultInitializer: {
        ...field.defaultInitializer,
        physicalSpan: project(field.defaultInitializer.span)
      }
    } : {})
  }))
});

const recordDiagnostics = (
  parsed: DslRecordParseResult,
  logical: LogicalStatement,
  sourceRevision: number,
  project: (span: DslSpan) => DslPhysicalSpan | null
): DslDiagnostic[] => parsed.diagnostics.map((item) => {
  const physicalSpan = project(item.span);
  return {
    severity: "error",
    line: logical.range.startLine,
    column: item.span.start + 1,
    message: item.message,
    sourceRevision,
    ...(item.code ? { code: item.code } : {}),
    ...(item.presentation ? { presentation: item.presentation } : item.code ? { presentation: { key: `diagnostic.${item.code}` } } : {}),
    ...(physicalSpan ? { physicalSpan } : {})
  };
});

type RecordEntry = {
  logical: LogicalStatement;
  statement: Extract<DslStatement, { kind: "recordDefinition" }>;
  diagnostics: readonly DslDiagnostic[];
  enclosingBeforeInsert: ReturnType<typeof core.dslScopeBeforeParsedLine>;
};

const parseRecordEntries = (base: ParseDslResult): RecordEntry[] => {
  const entries: RecordEntry[] = [];
  for (const logical of base.sourceMap.statements) {
    if (logical.structural !== null || !recordHead.test(logical.logicalText)) continue;
    const project = (span: DslSpan) => physicalSpanForLogicalRange(base.sourceMap, logical, span);
    const parsed = parseDslRecordDefinitionStatement(logical.logicalText);
    if (!parsed.statement) continue;
    entries.push({
      logical,
      statement: recordStatementToDslStatement(parsed.statement, logical, base.sourceRevision, project),
      diagnostics: recordDiagnostics(parsed, logical, base.sourceRevision, project),
      enclosingBeforeInsert: core.dslScopeBeforeParsedLine(base, logical.range.startLine)
    });
  }
  return entries;
};

const mergeRecordStatements = (
  base: ParseDslResult,
  records: readonly RecordEntry[]
): DslStatement[] => {
  const merged = [
    ...base.statements.map((statement, oldIndex) => ({ statement, oldIndex, record: null as RecordEntry | null })),
    ...records.map((record) => ({ statement: record.statement as DslStatement, oldIndex: null, record }))
  ].sort((left, right) => left.statement.documentRange.from - right.statement.documentRange.from);

  const newIndexByOldIndex = new Map<number, number>();
  for (const [newIndex, entry] of merged.entries()) {
    if (entry.oldIndex !== null) newIndexByOldIndex.set(entry.oldIndex, newIndex);
  }

  for (const entry of merged) {
    if (entry.oldIndex !== null) {
      const enclosing = entry.statement.enclosing;
      if (enclosing) {
        const remapped = newIndexByOldIndex.get(enclosing.statementIndex);
        entry.statement.enclosing = remapped === undefined ? null : { ...enclosing, statementIndex: remapped };
      }
      if (entry.statement.kind === "element" && entry.statement.extractPart) {
        const extractPart = entry.statement.extractPart;
        const declarationIndex = newIndexByOldIndex.get(extractPart.declarationIndex);
        if (declarationIndex === undefined) {
          throw new Error("extract member declaration was not present during record insertion");
        }
        entry.statement.extractPart = { ...extractPart, declarationIndex };
      }
      continue;
    }
    const enclosing = entry.record?.enclosingBeforeInsert;
    if (!enclosing) continue;
    const remapped = newIndexByOldIndex.get(enclosing.statementIndex);
    entry.statement.enclosing = remapped === undefined ? null : { ...enclosing, statementIndex: remapped };
  }

  return merged.map((entry) => entry.statement);
};

const withoutCoreRecordUnknownDiagnostics = (
  diagnostics: readonly DslDiagnostic[],
  recordLines: ReadonlySet<number>
) => diagnostics.filter((item) => !(
  item.code === "unknown-dsl-keyword" &&
  recordLines.has(item.line) &&
  item.message.includes("record")
));

const unknownRecordTypeDiagnostics = (
  base: ParseDslResult,
  records: readonly RecordEntry[]
): DslDiagnostic[] => {
  // A bare identifier is valid record-type syntax. Preserve the existing
  // unknown-type diagnostic/Quick Fix only when the source contains no
  // declaration with that name at all; source-order, kind, ambiguity, and
  // nominal resolution remain semantic responsibilities.
  const declarationNames = new Set<string>();
  for (const statement of base.statements) {
    if (statement.name) declarationNames.add(statement.name);
  }
  for (const record of records) {
    if (record.statement.name) declarationNames.add(record.statement.name);
  }

  const diagnostics: DslDiagnostic[] = [];
  const add = (statement: DslStatement, span: DslSpan, name: string, moduleParameter: boolean) => {
    if (declarationNames.has(name) || name.includes("::")) return;
    const logical = base.logicalStatementByRangeFrom.get(statement.documentRange.from);
    const physicalSpan = logical ? physicalSpanForLogicalRange(base.sourceMap, logical, span) : null;
    diagnostics.push({
      severity: "error",
      line: statement.line,
      column: span.start + 1,
      code: "unknown-type",
      presentation: { key: "diagnostic.unknown-type", parameters: { type: name } },
      message: moduleParameter
        ? `不明な型注釈です: ${name}。module parameter の型は number/string/boolean/choice(...)/point/line/path/point[]/line[]/path[] または record 型を指定してください。`
        : `不明な型注釈です: ${name}`,
      sourceRevision: base.sourceRevision,
      exactSpanOnly: true,
      ...(physicalSpan ? { physicalSpan } : {})
    });
  };

  for (const statement of base.statements) {
    const recordType = statement.kind === "typedDeclaration"
      ? nominalRecordTypeOfDslValueType(dslRequiredValueTypeOf(statement.valueType))
      : null;
    if (recordType) {
      const span = statement.payloadSpans.type;
      if (span) add(statement, span, recordType.name, false);
      continue;
    }
    if (statement.kind !== "moduleDefinition") continue;
    for (const parameter of statement.parameters) {
      if (parameter.recordTypeReference && parameter.typeSpan) {
        add(statement, parameter.typeSpan, parameter.recordTypeReference.name, true);
      }
    }
  }

  return diagnostics;
};

export const parseDslSnapshot = (snapshot: SourceSnapshot): ParseDslResult => {
  const base = core.parseDslSnapshot(snapshot);
  annotateGeometryArraySourceTypes(base);
  const records = parseRecordEntries(base);
  const recordLines = new Set(records.map((entry) => entry.logical.range.startLine));
  const unknownTypes = unknownRecordTypeDiagnostics(base, records);
  const statements = records.length > 0 ? mergeRecordStatements(base, records) : base.statements;
  const invalidExampleRecords = statements.flatMap((statement, index): DslDiagnostic[] =>
    statement.kind === "recordDefinition" && enclosingExampleIndex(statements, index) !== undefined
      ? [{
          severity: "error", code: "example-invalid-statement", line: statement.line, column: 1,
          sourceRevision: statement.sourceRevision, physicalSpan: statement.physicalSpan,
          message: "example 内ではこの文を使用できません。"
        }]
      : []);
  return {
    ...base,
    statements,
    diagnostics: [
      ...withoutCoreRecordUnknownDiagnostics(base.diagnostics, recordLines),
      ...records.flatMap((entry) => entry.diagnostics),
      ...invalidExampleRecords,
      ...unknownTypes
    ]
  };
};

/** Compatibility/test wrapper. Product callers must provide their source snapshot. */
export const parseDsl = (source: string): ParseDslResult =>
  parseDslSnapshot({ normalizedSource: source.replace(/\r\n/g, "\n"), sourceRevision: 0 });

export const isElementDslStatement = (statement: DslStatement) =>
  statement.kind === "recordDefinition" ? false : core.isElementDslStatement(statement);

export const dslScopeBeforeLine = (source: string, line: number) =>
  core.dslScopeBeforeParsedLine(parseDsl(source), line);
