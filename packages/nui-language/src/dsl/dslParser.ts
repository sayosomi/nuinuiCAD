import type { DslDiagnostic, DslSpan, DslStatement, ParseDslResult } from "./dslTypes";
import { physicalSpanForLogicalRange, type SourceSnapshot } from "./logicalStatementSourceMap";
import { annotateGeometryArraySourceTypes } from "./geometryArraySourceAnnotations";
import { dslRequiredValueTypeOf, nominalRecordTypeOfDslValueType } from "./dslValueTypes";
import { unknownTypeDiagnostic } from "./dslUnknownNameDiagnostic";
import * as core from "./dslParserCore";

export {
  blockFrameKind,
  dslScopeBeforeParsedLine,
  dslStatementKeywordCompletions,
  dslStatementKeywords
} from "./dslParserCore";

/** Error-bearing transformation drafts can retain Source authoring metadata.
 * This does not make the document valid or relax the final evaluation gate. */
export const isTransformationAuthoringDiagnostic = (
  diagnostic: DslDiagnostic,
  statements: readonly DslStatement[]
): boolean => ["malformed-transformation-target", "missing-transformation-call-open", "missing-construction-argument"]
  .includes(diagnostic.code ?? "") && statements.some((statement) =>
    statement.kind === "transformation" && diagnostic.line >= statement.line && diagnostic.line <= statement.endLine
  );

const unknownRecordTypeDiagnostics = (
  base: ParseDslResult
): DslDiagnostic[] => {
  // A bare identifier is valid record-type syntax. Preserve the existing
  // unknown-type diagnostic/Quick Fix only when the source contains no
  // declaration with that name at all; source-order, kind, ambiguity, and
  // nominal resolution remain semantic responsibilities.
  const declarationNames = new Set<string>();
  for (const statement of base.statements) {
    if (statement.name) declarationNames.add(statement.name);
  }

  const diagnostics: DslDiagnostic[] = [];
  const add = (statement: DslStatement, span: DslSpan, name: string, moduleParameter: boolean) => {
    if (declarationNames.has(name) || name.includes("::")) return;
    const logical = base.logicalStatementByRangeFrom.get(statement.documentRange.from);
    // A nominal reference owns the type identifier, not its optional/type
    // wrapper or surrounding trivia. The parsed name and declaration span
    // are the authority; never recover it by searching a diagnostic string.
    if(logical){
      const annotation=logical.logicalText.slice(span.start,span.end);
      const leading=annotation.length-annotation.trimStart().length;
      if(annotation.slice(leading).startsWith(name))span={start:span.start+leading,end:span.start+leading+name.length};
    }
    const physicalSpan = logical ? physicalSpanForLogicalRange(base.sourceMap, logical, span) : null;
    const issue = unknownTypeDiagnostic(name, span, moduleParameter
        ? `不明な型注釈です: ${name}。module parameter の型は number/string/boolean/choice(...)/point/line/path/point[]/line[]/path[] または record 型を指定してください。`
        : `不明な型注釈です: ${name}`);
    diagnostics.push({
      severity: "error",
      line: statement.line,
      column: span.start + 1,
      code: issue.code,
      presentation: issue.presentation,
      message: issue.message,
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

export const parseDslSnapshot = (snapshot: SourceSnapshot, _stagedAuthoredEndpoint?: true, _namespaceTransition?: true): ParseDslResult => {
  void _stagedAuthoredEndpoint; void _namespaceTransition;
  const base = core.parseDslSnapshot(snapshot, true);
  annotateGeometryArraySourceTypes(base);
  return { ...base, diagnostics: [...base.diagnostics, ...unknownRecordTypeDiagnostics(base)] };
};

/** Compatibility/test wrapper. Product callers must provide their source snapshot. */
export const parseDsl = (source: string): ParseDslResult =>
  parseDslSnapshot({ normalizedSource: source.replace(/\r\n/g, "\n"), sourceRevision: 0 });

export const isElementDslStatement = (statement: DslStatement) =>
  statement.kind === "recordDefinition" ? false : core.isElementDslStatement(statement);

export const dslScopeBeforeLine = (source: string, line: number) =>
  core.dslScopeBeforeParsedLine(parseDsl(source), line);
