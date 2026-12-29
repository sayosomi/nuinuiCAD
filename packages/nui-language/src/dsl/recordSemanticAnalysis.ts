import { findDirectedDependencyComponents } from "../document/dependencyComponents";
import { matchingDslDelimiter, scanCallArgs } from "./dslArgScanner";
import type { DslDiagnostic, DslDiagnosticPresentation, DslRecordField, DslRecordTypeReference, DslSpan, DslStatement } from "./dslTypes";
import type { DslPhysicalSpan } from "./logicalStatementSourceMap";
import { parseDslAuthoredGeometryOperandReference, parseDslSourceReference, parseDslSourceReferenceAt } from "./dslReferenceTokens";
import type { SourceLexicalLookupWithExternal, SourceLexicalExternalNamespaceMember, SourceLexicalExternalLookup } from "./sourceLexicalNamespaceIndex";
import { isBareDslIdentifierChar } from "./dslTokens";
import { projectAuthoredLoopMember, projectAuthoredCollectionIndex, projectAuthoredPublicCollectionIndex, type ScalarExpressionAst } from "../scalars/expressionAst";
import type { ScalarExpressionType } from "../scalars/types";
import { numericGeometryPropertySupportedByStaticTarget, numericGeometryStaticTargetForModuleInterface } from "../geometry/numericGeometryProperties";
import { dslValueTypeWithRecordIdentity, isDslRecordValueType, isDslGeometryValueType, scalarExpressionTypeOfDslValueType } from "./dslValueTypes";
import type { DslValueType } from "./dslValueTypes";
import { dslCoalesceResultType, dslRequiredValueTypeOf, isDslArrayValueType, isDslOptionalValueType, nominalRecordTypeOfDslValueType } from "./dslValueTypes";
import { parseScalarExpression } from "../scalars/expressionParser";
import { collectScalarExpressionReferences } from "../scalars/expressionReferenceCollector";
import { parseGeometryArrayExpression, type GeometryArrayExpression } from "./geometryArrayExpression";
import { encodeIdentityTuple } from "../document/identityTuple";

export type RecordTypeIdentity = string;

/** The original defining document remains part of nominal identity across facades. */
export const documentRecordTypeIdentity = (documentId: string, statementId: string): RecordTypeIdentity =>
  `record-type:${encodeIdentityTuple([documentId, statementId])}`;
export type RecordValueIdentity = string;

export const inlineRecordCollectionMemberId = (owner: string, literalOrdinal: number, index: number): string =>
  `record-array-member:${encodeIdentityTuple([owner, String(literalOrdinal), String(index)])}`;

export type RecordFieldIdentity = {
  recordStatementId: RecordTypeIdentity;
  fieldIndex: number;
};

export type RecordFieldSemantic = {
  identity: RecordFieldIdentity;
  fieldIndex: number;
  name: string;
  type: DslValueType;
  nameSpan: DslSpan;
  typeSpan: DslSpan;
  defaultInitializer?: NonNullable<DslRecordField["defaultInitializer"]>;
};

export type RecordComputedFieldSemantic = RecordFieldSemantic & {
  source: Extract<DslStatement, { kind: "recordComputedField" }>;
};

export type RecordDefinitionSemantic = {
  statementId: RecordTypeIdentity;
  statementIndex: number;
  name: string;
  fields: readonly RecordFieldSemantic[];
  computedFields?: readonly RecordComputedFieldSemantic[];
};

export const readableRecordFields = (definition: RecordDefinitionSemantic): readonly RecordFieldSemantic[] =>
  definition.computedFields?.length ? [...definition.fields, ...definition.computedFields] : definition.fields;

export type RecordTypeReferenceSemantic = {
  sourceName: string;
  span: DslSpan;
  typeIdentity: RecordTypeIdentity | null;
  resolution: "resolved" | "undefined" | "forward" | "ambiguous" | "notRecord";
};

export type RecordConstructorFieldSemantic = {
  field: RecordFieldIdentity;
  fieldName: string;
  labelSpan: DslSpan;
  value: string;
  valueSpan: DslSpan;
  expectedType: DslValueType;
  /** An omitted field originates at the canonical record definition, not the constructor. */
  defaultOrigin?: { recordStatementId: RecordTypeIdentity; fieldIndex: number; statementIndex: number; documentId?: import("../document/multiDocumentPrimitives").DocumentId };
};

export type RecordConstructorSemantic = {
  name: string;
  nameSpan: DslSpan;
  targetTypeIdentity: RecordTypeIdentity | null;
  fields: readonly RecordConstructorFieldSemantic[];
};

export type RecordConstructorParseIssue = {
  code: string;
  span: DslSpan;
  message: string;
  presentation?: DslDiagnosticPresentation;
};

/**
 * Parses the already-recognized named fields of a record constructor. Record
 * semantic analysis remains the owner of constructor shape and field identity;
 * Module semantic analysis uses this narrow parser for inline Module
 * arguments without inventing a second constructor grammar.
 */
export type RecordConstructorParseResult = {
  name: string;
  nameSpan: DslSpan;
  argsSpan: DslSpan;
  fields: readonly RecordConstructorFieldSemantic[];
  issues: readonly RecordConstructorParseIssue[];
};

export type RecordValueReferenceSemantic = {
  name: string;
  span: DslSpan;
  targetTypeIdentity: RecordTypeIdentity | null;
  /** Exact lexical owner of a local whole-Record alias (including forward reads). */
  targetValueStatementId?: RecordValueIdentity;
  deferredAuthoredModuleExport?: true;
  deferredLoopMember?: true;
  iterationStatementId?: string;
  valueType?: DslValueType;
  /** Alias proven non-optional inside its owning some arm. */
  optionalMatchBinder?: true;
};

/** Record-valued control flow keeps its scalar condition/scrutinee AST, while
 * constructor/reference leaves stay owned by this nominal-record analyzer. */
export type RecordValueExpressionSemantic =
  | {
      kind: "constructor";
      span: DslSpan;
      constructor: RecordConstructorSemantic;
      valueType?: DslValueType;
    }
  | {
      kind: "reference";
      span: DslSpan;
      reference: RecordValueReferenceSemantic;
      valueType?: DslValueType;
    }
  | {
      kind: "none";
      span: DslSpan;
      valueType?: DslValueType;
    }
  | {
      kind: "coalesce";
      span: DslSpan;
      left: RecordValueExpressionSemantic | null;
      right: RecordValueExpressionSemantic | null;
      valueType?: DslValueType;
    }
  | {
      kind: "collectionIndex";
      span: DslSpan;
      expression: Extract<ScalarExpressionAst, { kind: "collectionIndex" }>;
      valueType?: DslValueType;
  }
  | {
      kind: "if";
      span: DslSpan;
      condition: ScalarExpressionAst;
      thenBranch: RecordValueExpressionSemantic | null;
      elseBranch: RecordValueExpressionSemantic | null;
      valueType?: DslValueType;
  }
  | {
      kind: "match";
      span: DslSpan;
      scrutinee: ScalarExpressionAst;
      optionalRecordMatch?: true;
      arms: readonly {
        label: string;
        labelSpan: DslSpan;
        choiceMarker?: true;
        binder?: string;
        binderSpan?: DslSpan;
        expression: RecordValueExpressionSemantic | null;
      }[];
      valueType?: DslValueType;
    };

export type RecordValueSemantic = {
  statementId: RecordValueIdentity;
  statementIndex: number;
  name: string;
  typeReference: RecordTypeReferenceSemantic;
  typeIdentity: RecordTypeIdentity | null;
  constructor: RecordConstructorSemantic | null;
  reference: RecordValueReferenceSemantic | null;
  valueExpression: RecordValueExpressionSemantic | null;
  declaredValueType?: DslValueType;
  /** An immutable literal occurrence owned by an authored collection statement. */
  inlineCollectionMember?: { collectionStatementId: string; literalOrdinal: number; span: DslSpan; conditional?: true };
};

export type RecordModuleParameterSemantic = {
  definitionStatementId: string;
  parameterIndex: number;
  name: string;
  typeReference: RecordTypeReferenceSemantic;
  typeIdentity: RecordTypeIdentity | null;
  valueType?: DslValueType;
};

export type AuthoredRecordImportUse = {
  readonly role: "type" | "constructor";
  readonly statementIndex: number;
  readonly statementId: string;
  readonly ownerIndex: number | null;
  readonly importStatementIndex: number;
  readonly importStatementId: string;
  readonly span: DslSpan;
  readonly name: string;
  readonly memberName: string;
  readonly nominalIdentity: RecordTypeIdentity;
};

export const authoredRecordImportUse = (
  role: AuthoredRecordImportUse["role"], lookup: SourceLexicalExternalLookup,
  statementIndex: number, statementId: string, ownerIndex: number | null,
  span: DslSpan, name: string, nominalIdentity: RecordTypeIdentity
): AuthoredRecordImportUse => ({
  role, statementIndex, statementId, ownerIndex, span, name, nominalIdentity, memberName: lookup.member.name,
  importStatementIndex: lookup.namespace.statementIndex,
  importStatementId: lookup.namespace.statementId
});

const authoredRecordImportsByAnalysis = new WeakMap<RecordSemanticAnalysis, readonly AuthoredRecordImportUse[]>();
export const authoredRecordImportsForAnalysis = (analysis: RecordSemanticAnalysis) =>
  authoredRecordImportsByAnalysis.get(analysis) ?? [];

export type RecordSemanticAnalysis = {
  definitionsByStatementId: ReadonlyMap<RecordTypeIdentity, RecordDefinitionSemantic>;
  definitionsByStatementIndex: ReadonlyMap<number, RecordDefinitionSemantic>;
  valuesByStatementId: ReadonlyMap<RecordValueIdentity, RecordValueSemantic>;
  valuesByStatementIndex: ReadonlyMap<number, RecordValueSemantic>;
  moduleParameters: readonly RecordModuleParameterSemantic[];
  /** Mandatory whole-Record alias edges, retained even for partial analysis. */
  recordAliasDependencies?: readonly { from: RecordValueIdentity; to: RecordValueIdentity; span: DslSpan }[];
  diagnostics: readonly DslDiagnostic[];
};

export type RecordSemanticAnalysisInput = {
  statements: readonly DslStatement[];
  stableStatementIdByIndex: ReadonlyMap<number, string>;
  resolveDeclaration: (statementIndex: number, name: string) => SourceLexicalLookupWithExternal;
  resolveIterationRecordSource?: (statementIndex: number, name: string) =>
    | { kind: "record"; statementId: string; sourceStatementIndex: number; sourceTypeSpan?: DslSpan | null; valueType: DslValueType }
    | { kind: "notRecord" }
    | null;
  resolveAuthoredInstanceStatementIndex?: (statementIndex: number, receiver: string) => number | null;
  identityForDefinition?: (statementId: string) => string;
  externalDefinitions?: ReadonlyMap<string, RecordDefinitionSemantic>;
  resolveExternalDefinition?: (member: SourceLexicalExternalNamespaceMember) => RecordDefinitionSemantic | null;
  deferImportedTypes?: boolean;
  stagedAuthoredEndpoint?: true;
};

const recordImportCollectors = new WeakMap<RecordSemanticAnalysisInput, AuthoredRecordImportUse[]>();
const retainRecordImport = (
  input: RecordSemanticAnalysisInput, role: AuthoredRecordImportUse["role"], lookup: SourceLexicalExternalLookup,
  index: number, span: DslSpan, name: string, nominal: RecordTypeIdentity
) => {
  const rows = recordImportCollectors.get(input);
  const statementId = input.stableStatementIdByIndex.get(index);
  if (rows && statementId && lookup.namespace.kind === "import") {
    rows.push(authoredRecordImportUse(role, lookup, index, statementId, moduleOwnerIndexOf(input.statements, index), span, name, nominal));
  }
};

const projectSpan = (statement: DslStatement, span: DslSpan): DslPhysicalSpan | null => {
  const segments: { from: number; to: number }[] = [];
  let logicalStart = 0;
  for (const segment of statement.physicalSpan.segments) {
    const length = segment.to - segment.from;
    const logicalEnd = logicalStart + length;
    const from = Math.max(span.start, logicalStart);
    const to = Math.min(span.end, logicalEnd);
    if (from < to) {
      segments.push({
        from: segment.from + from - logicalStart,
        to: segment.from + to - logicalStart
      });
    }
    logicalStart = logicalEnd + 1;
  }
  return segments.length > 0 ? { segments, sourceRevision: statement.sourceRevision } : null;
};

const diagnostic = (
  statement: DslStatement,
  span: DslSpan,
  code: string,
  message: string,
  parameters?: Readonly<Record<string, string | number | boolean>>
): DslDiagnostic => {
  const physicalSpan = projectSpan(statement, span);
  return {
    severity: "error",
    line: statement.line,
    column: span.start + 1,
    code,
    message,
    presentation: {
      key: `diagnostic.${code}`,
      ...(parameters ? { parameters } : {})
    },
    exactSpanOnly: true,
    ...(physicalSpan ? { physicalSpan } : {})
  };
};

/** A literal none may not supply a resolved, required nominal Record.
 * This is an input type check, independent of its projected scalar leaves. */
export const requiredRecordNoneIssue = (expectedType: DslValueType | null | undefined, span: DslSpan) =>
  isDslRecordValueType(expectedType) && expectedType.identity ? {
    code: "none-requires-optional-type",
    span,
    message: "none は基底型が確定した optional 型の文脈でのみ使用できます。",
    presentation: { key: "diagnostic.none-requires-optional-type" }
  } : null;

/** The exact resolved nominal receiver retains its authored optional wrapper.
 * A required Record input may not implicitly unwrap that receiver. */
export const requiredRecordReferenceNeedsResolution = (
  actualType: DslValueType | null | undefined,
  actualIdentity: RecordTypeIdentity | null | undefined,
  expectedIdentity: RecordTypeIdentity | null | undefined,
  allowOptionalReference: boolean
): boolean => !allowOptionalReference && Boolean(expectedIdentity) && actualIdentity === expectedIdentity &&
  isDslOptionalValueType(actualType) && isDslRecordValueType(actualType.valueType);

const definitionIdAt = (
  stableStatementIdByIndex: ReadonlyMap<number, string>,
  statementIndex: number,
  owner: string
) => {
  const id = stableStatementIdByIndex.get(statementIndex);
  if (id === undefined) throw new Error(`recordSemanticAnalysis: no stable statement identity for ${owner} at index ${statementIndex}`);
  return id;
};

const resolveRecordType = (
  input: RecordSemanticAnalysisInput,
  definitionsByStatementIndex: ReadonlyMap<number, RecordDefinitionSemantic>,
  statement: DslStatement,
  statementIndex: number,
  type: DslRecordTypeReference,
  span: DslSpan,
  diagnostics: DslDiagnostic[]
): RecordTypeReferenceSemantic => {
  const lookup = input.resolveDeclaration(statementIndex, type.name);
  if (lookup.kind === "external") {
    const definition = input.resolveExternalDefinition?.(lookup.member);
    if (definition) {
      // Type wrappers follow the nominal name. Preserve the original diagnostic span.
      retainRecordImport(input, "type", lookup, statementIndex,
        { start: span.start, end: span.start + type.name.length }, type.name, definition.statementId);
      return { sourceName: type.name, span, typeIdentity: definition.statementId, resolution: "resolved" };
    }
  }
  if (input.deferImportedTypes && type.name.includes("::")) return { sourceName: type.name, span, typeIdentity: null, resolution: "undefined" };
  if (lookup.kind === "external") {
    diagnostics.push(diagnostic(statement, span, "record-type-not-record", `型名「${type.name}」は record definition を参照していません。`, { name: type.name }));
    return { sourceName: type.name, span, typeIdentity: null, resolution: "notRecord" };
  }
  if (lookup.kind === "resolved") {
    if (lookup.declaration.kind === "recordDefinition") {
      const definition = definitionsByStatementIndex.get(lookup.declaration.statementIndex);
      if (definition) return { sourceName: type.name, span, typeIdentity: definition.statementId, resolution: "resolved" };
    }
    diagnostics.push(diagnostic(statement, span, "record-type-not-record", `型名「${type.name}」は record definition を参照していません。`, { name: type.name }));
    return { sourceName: type.name, span, typeIdentity: null, resolution: "notRecord" };
  }
  if (lookup.kind === "forward") {
    diagnostics.push(diagnostic(statement, span, "record-type-forward-reference", `record 型「${type.name}」はこの位置より後で宣言されているため、まだ参照できません。`, { name: type.name }));
    return { sourceName: type.name, span, typeIdentity: null, resolution: "forward" };
  }
  if (lookup.kind === "ambiguous") {
    diagnostics.push(diagnostic(statement, span, "record-type-ambiguous", `record 型「${type.name}」は複数の宣言と一致するため一意に解決できません。`, { name: type.name }));
    return { sourceName: type.name, span, typeIdentity: null, resolution: "ambiguous" };
  }
  diagnostics.push(diagnostic(statement, span, "record-type-undefined", `未定義の record 型「${type.name}」を参照しています。`, { name: type.name }));
  return { sourceName: type.name, span, typeIdentity: null, resolution: "undefined" };
};

const isBareIdentifier = (text: string) => text.length > 0 && [...text].every((character) => isBareDslIdentifierChar(character));

const trimSpan = (source: string, start: number, end: number): DslSpan => {
  while (start < end && /\s/.test(source[start]!)) start += 1;
  while (end > start && /\s/.test(source[end - 1]!)) end -= 1;
  return { start, end };
};

type ConstructorCandidate = {
  name: string;
  nameSpan: DslSpan;
  argsSpan: DslSpan;
};

const constructorCandidate = (
  initializer: string,
  initializerSpan: DslSpan
): ConstructorCandidate | null => {
  const local = trimSpan(initializer, 0, initializer.length);
  const open = initializer.indexOf("(", local.start);
  if (open < 0) return null;
  const nameSpanLocal = trimSpan(initializer, local.start, open);
  const name = initializer.slice(nameSpanLocal.start, nameSpanLocal.end);
  if (!name.split("::").every(isBareIdentifier)) return null;
  const close = matchingDslDelimiter(initializer, open);
  if (close < 0) return null;
  const trailing = trimSpan(initializer, close + 1, initializer.length);
  if (trailing.start < trailing.end) return null;
  return {
    name,
    nameSpan: { start: initializerSpan.start + nameSpanLocal.start, end: initializerSpan.start + nameSpanLocal.end },
    argsSpan: { start: initializerSpan.start + open + 1, end: initializerSpan.start + close }
  };
};

const omittedRecordConstructorField = (
  definition: RecordDefinitionSemantic,
  field: RecordFieldSemantic
): RecordConstructorFieldSemantic[] => {
  const initializer = field.defaultInitializer;
  if (!initializer && !isDslOptionalValueType(field.type)) return [];
  return [{
    field: field.identity,
    fieldName: field.name,
    labelSpan: field.nameSpan,
    value: initializer?.text ?? "none",
    valueSpan: initializer?.span ?? field.nameSpan,
    expectedType: field.type,
    ...(initializer ? { defaultOrigin: { recordStatementId: definition.statementId, fieldIndex: field.fieldIndex, statementIndex: definition.statementIndex } } : {})
  }];
};

const recordConstructorLocalArgumentIssues = (
  fields: readonly RecordConstructorFieldSemantic[],
  args: ReturnType<typeof scanCallArgs>["args"]
): RecordConstructorParseIssue[] => {
  const issues: RecordConstructorParseIssue[] = [];
  // Check the written scope even if a different field forces the record
  // through deferred default/branch lowering rather than the root AST path.
  const duplicateNames = new Set<string>();
  const seenNames = new Set<string>();
  for (const arg of args) {
    if (arg.key === null) continue;
    if (seenNames.has(arg.key)) duplicateNames.add(arg.key);
    seenNames.add(arg.key);
  }
  const earlierNumbers = new Set<string>();
  for (const field of fields) {
    if (field.value.includes(".") && scalarExpressionTypeOfDslValueType(field.expectedType)) {
      const parsed = parseScalarExpression(field.value, { start: 0, end: field.value.length },
        { allowLocalArgumentReference: true });
      const report = (code: string, span: DslSpan, message: string) => issues.push({
        code, message, span: { start: field.valueSpan.start + span.start, end: field.valueSpan.start + span.end }
      });
      if (parsed.ast) {
        for (const ref of collectScalarExpressionReferences(parsed.ast, { includeCallLocalArguments: true })) {
          if (ref.callLocalArgument && !ref.nestedCallLocalArgument && !earlierNumbers.has(ref.name)) {
            report("local-argument-unavailable", ref.span, `同じ呼び出し内で先に記述された数値引数「${ref.name}」を指定してください。`);
          }
        }
      } else {
        for (const diagnostic of parsed.diagnostics) {
          if (diagnostic.code === "local-argument-nested-call") report(diagnostic.code, diagnostic.span, diagnostic.message);
        }
      }
    }
    if (field.expectedType.kind === "number" && !duplicateNames.has(field.fieldName)) {
      earlierNumbers.add(field.fieldName);
    }
  }
  return issues;
};

export const parseRecordConstructorFields = ({
  initializer,
  initializerSpan,
  definition
}: {
  initializer: string;
  initializerSpan: DslSpan;
  definition: RecordDefinitionSemantic;
}): RecordConstructorParseResult | null => {
  const candidate = constructorCandidate(initializer, initializerSpan);
  if (!candidate) return null;
  const localArgsSpan = {
    start: candidate.argsSpan.start - initializerSpan.start,
    end: candidate.argsSpan.end - initializerSpan.start
  };
  const scanned = scanCallArgs(initializer, localArgsSpan);
  const issues: RecordConstructorParseIssue[] = scanned.errors.map((error) => ({
    code: error.code ?? "record-constructor-invalid-argument",
    span: {
      start: initializerSpan.start + error.span.start,
      end: initializerSpan.start + error.span.end
    },
    message: error.message,
    ...(error.presentation ? { presentation: error.presentation } : {})
  }));
  const knownFields = new Map(definition.fields.map((field) => [field.name, field] as const));
  const firstLabel = new Set<string>();
  const fields: RecordConstructorFieldSemantic[] = [];
  for (const argument of scanned.args) {
    const valueSpan = {
      start: initializerSpan.start + argument.valueSpan.start,
      end: initializerSpan.start + argument.valueSpan.end
    };
    if (argument.key === null || !argument.keySpan) {
      issues.push({
        code: "record-constructor-positional-argument",
        span: valueSpan,
        message: "record constructor の引数は named-only です。"
      });
      continue;
    }
    const labelSpan = {
      start: initializerSpan.start + argument.keySpan.start,
      end: initializerSpan.start + argument.keySpan.end
    };
    if (firstLabel.has(argument.key)) {
      issues.push({
        code: "record-constructor-duplicate-field",
        span: labelSpan,
        message: `record constructor field「${argument.key}」が重複しています。`,
        presentation: { key: "diagnostic.record-constructor-duplicate-field", parameters: { field: argument.key } }
      });
      continue;
    }
    firstLabel.add(argument.key);
    const field = knownFields.get(argument.key);
    if (!field) {
      if (definition.computedFields?.some(candidate => candidate.name === argument.key)) {
        issues.push({
          code: "record-constructor-readonly-field", span: labelSpan,
          message: `計算フィールド「${argument.key}」は constructor 引数に指定できません。`,
          presentation: { key: "diagnostic.record-constructor-readonly-field", parameters: { field: argument.key } }
        });
        continue;
      }
      issues.push({
        code: "record-constructor-unknown-field",
        span: labelSpan,
        message: `record「${definition.name}」に field「${argument.key}」はありません。`,
        presentation: { key: "diagnostic.record-constructor-unknown-field", parameters: { record: definition.name, field: argument.key } }
      });
      continue;
    }
    fields.push({
      field: field.identity,
      fieldName: field.name,
      labelSpan,
      value: argument.value,
      valueSpan,
      expectedType: field.type
    });
  }
  issues.push(...recordConstructorLocalArgumentIssues(fields, scanned.args));
  for (const field of definition.fields) {
    if (!firstLabel.has(field.name)) {
      if (field.defaultInitializer || isDslOptionalValueType(field.type)) continue;
      issues.push({
        code: "record-constructor-missing-field",
        span: candidate.nameSpan,
        message: `record constructor「${definition.name}」に必須 field「${field.name}」がありません。`,
        presentation: { key: "diagnostic.record-constructor-missing-field", parameters: { record: definition.name, field: field.name } }
      });
    }
  }
  return {
    name: candidate.name,
    nameSpan: candidate.nameSpan,
    argsSpan: candidate.argsSpan,
    fields: definition.fields.flatMap((field) => {
      const supplied = fields.find((entry) => entry.field.fieldIndex === field.fieldIndex);
      if (supplied) return [supplied];
      return omittedRecordConstructorField(definition, field);
    }),
    issues
  };
};

const moduleOwnerIndexOf = (statements: readonly DslStatement[], statementIndex: number): number | null => {
  const visited = new Set<number>();
  let enclosing = statements[statementIndex]?.enclosing ?? null;
  while (enclosing && !visited.has(enclosing.statementIndex)) {
    visited.add(enclosing.statementIndex);
    const owner = statements[enclosing.statementIndex];
    if (owner?.kind === "moduleDefinition") return enclosing.statementIndex;
    enclosing = owner?.enclosing ?? null;
  }
  return null;
};

const referenceSpan = (initializer: string, initializerSpan: DslSpan): DslSpan => {
  const startOffset = initializer.length - initializer.trimStart().length;
  const endOffset = initializer.trimEnd().length;
  return { start: initializerSpan.start + startOffset, end: initializerSpan.start + endOffset };
};

const recordModuleParameterAt = (
  statements: readonly DslStatement[],
  stableStatementIdByIndex: ReadonlyMap<number, string>,
  moduleParameterTypeByDefinitionAndIndex: ReadonlyMap<string, RecordModuleParameterSemantic>,
  statementIndex: number,
  name: string
): RecordModuleParameterSemantic | null => {
  const ownerIndex = moduleOwnerIndexOf(statements, statementIndex);
  if (ownerIndex === null) return null;
  const owner = statements[ownerIndex];
  if (owner?.kind !== "moduleDefinition") return null;
  const parameterIndex = owner.parameters.findIndex(
    (parameter) => parameter.name === name && parameter.recordTypeReference !== null && parameter.recordTypeReference !== undefined
  );
  const ownerId = stableStatementIdByIndex.get(ownerIndex);
  return parameterIndex >= 0 && ownerId
    ? moduleParameterTypeByDefinitionAndIndex.get(`${ownerId}:${parameterIndex}`) ?? null
    : null;
};

type RecordValueLeafAnalysis = {
  constructor: RecordConstructorSemantic | null;
  reference: RecordValueReferenceSemantic | null;
  collectionIndex: Extract<ScalarExpressionAst, { kind: "collectionIndex" }> | null;
};

const analyzeRecordValueLeaf = ({
  statements,
  stableStatementIdByIndex,
  input,
  definitionsByStatementIndex,
  valuesByStatementIndex,
  moduleParameterTypeByDefinitionAndIndex,
  statement,
  statementIndex,
  initializer,
  initializerSpan,
  expectedTypeReference,
  diagnostics
}: {
  statements: readonly DslStatement[];
  stableStatementIdByIndex: ReadonlyMap<number, string>;
  input: RecordSemanticAnalysisInput;
  definitionsByStatementIndex: ReadonlyMap<number, RecordDefinitionSemantic>;
  valuesByStatementIndex: ReadonlyMap<number, RecordValueSemantic>;
  moduleParameterTypeByDefinitionAndIndex: ReadonlyMap<string, RecordModuleParameterSemantic>;
  statement: Extract<DslStatement, { kind: "typedDeclaration" }>;
  statementIndex: number;
  initializer: string;
  initializerSpan: DslSpan;
  expectedTypeReference: RecordTypeReferenceSemantic;
  diagnostics: DslDiagnostic[];
}): RecordValueLeafAnalysis => {
  const paddedInitializer = `${" ".repeat(initializerSpan.start)}${initializer}`;
  const parsedScalar = parseScalarExpression(paddedInitializer, initializerSpan, { rolePostfix: input.stagedAuthoredEndpoint });
  if(input.stagedAuthoredEndpoint&&parsedScalar.ast?.kind==="referenceAccess"&&projectAuthoredLoopMember(parsedScalar.ast)){
    return {constructor:null,collectionIndex:null,reference:{name:initializer.trim(),span:referenceSpan(initializer,initializerSpan),
      targetTypeIdentity:null,deferredLoopMember:true}};
  }
  const publicIndex = parsedScalar.ast?.kind === "referenceAccess" ? projectAuthoredPublicCollectionIndex(parsedScalar.ast) : null;
  const publicReceiver = publicIndex?.authoredMember?.receiver;
  const instanceIndex = publicReceiver
    ? input.resolveAuthoredInstanceStatementIndex?.(statementIndex, publicReceiver.name) ?? null
    : null;
  // A Record field can have the same spelling as a public Module collection.
  // Only a lexical instance in this owner can defer its indexed export proof.
  const indexed = instanceIndex !== null && moduleOwnerIndexOf(statements, instanceIndex) === moduleOwnerIndexOf(statements, statementIndex)
    ? publicIndex
    : parsedScalar.ast?.kind === "collectionIndex" ? parsedScalar.ast
      : parsedScalar.ast?.kind === "referenceAccess" ? projectAuthoredCollectionIndex(parsedScalar.ast) : null;
  if (indexed) {
    return { constructor: null, reference: null, collectionIndex: indexed };
  }

  if (input.stagedAuthoredEndpoint) {
    const authored = parseDslAuthoredGeometryOperandReference(initializer);
    const member = authored?.postfix?.[0];
    if (authored && !authored.path.absolute && authored.postfix?.length === 1 && member?.kind === "member" && !member.optional) {
      // The lexical pass does not own Module public materialization or the
      // export type. Retain the exact authored spelling for that owner.
      return { constructor: null, collectionIndex: null, reference: {
        name: initializer.trim(), span: referenceSpan(initializer, initializerSpan), targetTypeIdentity: null, deferredAuthoredModuleExport: true
      } };
    }
  }
  if (parsedScalar.ast?.kind === "reference") {
    const span = referenceSpan(initializer, initializerSpan);
    const parsedReference = parseDslSourceReference(initializer);
    if (
      parsedReference.kind !== "valid" ||
      (parsedReference.reference.path.absolute &&
        (!input.stagedAuthoredEndpoint || moduleOwnerIndexOf(statements, statementIndex) !== null)) ||
      parsedReference.reference.path.segments.length === 0 ||
      parsedReference.reference.property !== null
    ) {
      diagnostics.push(diagnostic(statement, span, "record-reference-invalid", "record 値の参照は v1 では単一の whole-record `name` 参照で指定してください。"));
      return { constructor: null, reference: null, collectionIndex: null };
    }
    const name = parsedReference.reference.pathText;
    const iteration = input.resolveIterationRecordSource?.(statementIndex, name);
    if (iteration?.kind === "notRecord") {
      diagnostics.push(diagnostic(statement, span, "record-reference-not-record", `参照「${name}」は record 型の iteration binder ではありません。`, { name }));
      return { constructor: null, reference: null, collectionIndex: null };
    }
    if (iteration?.kind === "record") {
      const nominal = nominalRecordTypeOfDslValueType(dslRequiredValueTypeOf(iteration.valueType));
      const source = statements[iteration.sourceStatementIndex];
      const nominalRef = nominal && source ? resolveRecordType(
        input, definitionsByStatementIndex, source, iteration.sourceStatementIndex, nominal,
        iteration.sourceTypeSpan ?? span, diagnostics
      ) : null;
      const targetTypeIdentity = nominalRef?.typeIdentity ?? null;
      if (isDslOptionalValueType(iteration.valueType) && !isDslOptionalValueType(statement.valueType)) {
        diagnostics.push(diagnostic(statement, span, "record-reference-not-record", `optional record 参照「${name}」を必須 record へ暗黙変換できません。`, { name }));
      }
      if (targetTypeIdentity && expectedTypeReference.typeIdentity && targetTypeIdentity !== expectedTypeReference.typeIdentity) {
        diagnostics.push(diagnostic(statement, span, "record-nominal-type-mismatch", `参照「${name}」の nominal record 型は宣言された型「${expectedTypeReference.sourceName}」と一致しません。`, { name, expected: expectedTypeReference.sourceName }));
      }
      return { constructor: null, collectionIndex: null, reference: {
        name, span, targetTypeIdentity, iterationStatementId: iteration.statementId,
        valueType: targetTypeIdentity ? dslValueTypeWithRecordIdentity(iteration.valueType, targetTypeIdentity) : iteration.valueType
      } };
    }
    let targetTypeIdentity: RecordTypeIdentity | null = null;
    let targetValueStatementId: RecordValueIdentity | undefined;
    let targetValueType: DslValueType | undefined;
    const absolute = parsedReference.reference.path.absolute;
    // The canonical lexical resolver can prove relative namespace paths as
    // local Record declarations too. Only unresolved/nonlocal qualified
    // paths remain deferred to Module export authority.
    const resolvedLookup = input.resolveDeclaration(statementIndex, name);
    const lookup = absolute || parsedReference.reference.path.segments.length === 1 ||
      (resolvedLookup.kind === "resolved" && resolvedLookup.declaration.kind === "recordValue")
      ? resolvedLookup : null;
    const parameterSemantic = absolute || lookup === null || lookup.kind === "resolved" || lookup.kind === "ambiguous"
      ? null
      : recordModuleParameterAt(
          statements,
          stableStatementIdByIndex,
          moduleParameterTypeByDefinitionAndIndex,
          statementIndex,
          name
        );
    if (lookup !== null && lookup.kind === "resolved") {
      if (lookup.declaration.kind === "recordValue") {
        const target = valuesByStatementIndex.get(lookup.declaration.statementIndex);
        targetValueStatementId = lookup.declaration.statementId;
        targetTypeIdentity = target?.typeIdentity ?? null;
        targetValueType = target?.declaredValueType;
      } else {
        diagnostics.push(diagnostic(statement, span, "record-reference-not-record", `参照「${name}」は利用可能な record 値または record Module parameter ではありません。`, { name }));
      }
    } else if (lookup !== null && lookup.kind === "ambiguous") {
      diagnostics.push(diagnostic(statement, span, "record-value-ambiguous", `record 値「${name}」は複数の宣言と一致するため一意に解決できません。`, { name }));
    } else if (lookup !== null && parameterSemantic) {
      targetTypeIdentity = parameterSemantic.typeIdentity;
      targetValueType = parameterSemantic.valueType;
    } else if (lookup !== null && lookup.kind === "forward" && lookup.declarations.some((declaration) => declaration.kind === "recordValue")) {
      diagnostics.push(diagnostic(statement, span, "record-value-forward-reference", `record 値「${name}」はこの位置より後で宣言されているため、まだ参照できません。`, { name }));
    } else if (lookup !== null) {
      diagnostics.push(diagnostic(statement, span, "record-reference-not-record", `参照「${name}」は利用可能な record 値または record Module parameter ではありません。`, { name }));
    }
    if (targetTypeIdentity && expectedTypeReference.typeIdentity && targetTypeIdentity !== expectedTypeReference.typeIdentity) {
      diagnostics.push(diagnostic(statement, span, "record-nominal-type-mismatch", `参照「${name}」の nominal record 型は宣言された型「${expectedTypeReference.sourceName}」と一致しません。`, { name, expected: expectedTypeReference.sourceName }));
    }
    return {
      constructor: null,
      reference: { name, span, targetTypeIdentity, ...(targetValueStatementId ? { targetValueStatementId } : {}), ...(targetValueType ? { valueType: targetValueType } : {}) },
      collectionIndex: null
    };
  }

  const candidate = constructorCandidate(initializer, initializerSpan);
  if (!candidate) {
    const reference = parseDslSourceReferenceAt(initializer, 0);
    const hasField = reference.kind === "valid" && reference.reference.property !== null;
    diagnostics.push(diagnostic(statement, initializerSpan,
      hasField ? "record-reference-invalid" : "record-constructor-invalid",
      hasField ? "record 値には whole-record 参照または record collection の要素を指定してください。"
        : "record 値の初期化には `RecordName(field: value, ...)` constructor または同型 record 参照を指定してください。"));
    return { constructor: null, reference: null, collectionIndex: null };
  }
  const diagnosticStart = diagnostics.length;
  const targetLookup = input.resolveDeclaration(statementIndex, candidate.name);
  let targetDefinition: RecordDefinitionSemantic | null = null;
  if (targetLookup.kind === "external") {
    targetDefinition = input.resolveExternalDefinition?.(targetLookup.member) ?? null;
    if (!targetDefinition) diagnostics.push(diagnostic(statement, candidate.nameSpan, "record-constructor-not-record", `constructor target「${candidate.name}」は record definition ではありません。`, { name: candidate.name }));
  } else if (input.deferImportedTypes && candidate.name.includes("::")) {
    // The saved graph supplies this definition after its dependency catalogs are complete.
  } else if (targetLookup.kind === "resolved") {
    if (targetLookup.declaration.kind === "recordDefinition") {
      targetDefinition = definitionsByStatementIndex.get(targetLookup.declaration.statementIndex) ?? null;
    } else {
      diagnostics.push(diagnostic(statement, candidate.nameSpan, "record-constructor-not-record", `constructor target「${candidate.name}」は record definition ではありません。`, { name: candidate.name }));
    }
  } else if (targetLookup.kind === "forward") {
    diagnostics.push(diagnostic(statement, candidate.nameSpan, "record-constructor-forward-reference", `record constructor「${candidate.name}」はこの位置より後で宣言されているため、まだ使用できません。`, { name: candidate.name }));
  } else if (targetLookup.kind === "ambiguous") {
    diagnostics.push(diagnostic(statement, candidate.nameSpan, "record-constructor-ambiguous", `record constructor「${candidate.name}」は複数の宣言と一致するため一意に解決できません。`, { name: candidate.name }));
  } else {
    diagnostics.push(diagnostic(statement, candidate.nameSpan, "record-constructor-undefined", `未定義の record constructor「${candidate.name}」を参照しています。`, { name: candidate.name }));
  }
  if (targetDefinition && expectedTypeReference.typeIdentity && targetDefinition.statementId !== expectedTypeReference.typeIdentity) {
    diagnostics.push(diagnostic(statement, candidate.nameSpan, "record-nominal-type-mismatch", `constructor「${candidate.name}」の nominal record 型は宣言された型「${expectedTypeReference.sourceName}」と一致しません。`, { name: candidate.name, expected: expectedTypeReference.sourceName }));
  }
  const localArgsSpan = {
    start: candidate.argsSpan.start - initializerSpan.start,
    end: candidate.argsSpan.end - initializerSpan.start
  };
  const scanned = scanCallArgs(initializer, localArgsSpan);
  for (const error of scanned.errors) {
    const span = { start: initializerSpan.start + error.span.start, end: initializerSpan.start + error.span.end };
    diagnostics.push(diagnostic(statement, span, error.code ?? "record-constructor-invalid-argument", error.message, error.presentation?.parameters));
  }
  const knownFields = new Map(targetDefinition?.fields.map((field) => [field.name, field] as const) ?? []);
  const firstLabel = new Set<string>();
  const fields: RecordConstructorFieldSemantic[] = [];
  for (const argument of scanned.args) {
    const valueSpan = { start: initializerSpan.start + argument.valueSpan.start, end: initializerSpan.start + argument.valueSpan.end };
    if (argument.key === null || !argument.keySpan) {
      diagnostics.push(diagnostic(statement, valueSpan, "record-constructor-positional-argument", "record constructor の引数は named-only です。"));
      continue;
    }
    const labelSpan = { start: initializerSpan.start + argument.keySpan.start, end: initializerSpan.start + argument.keySpan.end };
    if (firstLabel.has(argument.key)) {
      diagnostics.push(diagnostic(statement, labelSpan, "record-constructor-duplicate-field", `record constructor field「${argument.key}」が重複しています。`, { field: argument.key }));
      continue;
    }
    firstLabel.add(argument.key);
    const field = knownFields.get(argument.key);
    if (!field) {
      if (targetDefinition?.computedFields?.some(candidate => candidate.name === argument.key)) {
        diagnostics.push(diagnostic(statement, labelSpan, "record-constructor-readonly-field",
          `計算フィールド「${argument.key}」は constructor 引数に指定できません。`, { field: argument.key }));
        continue;
      }
      if (targetDefinition) diagnostics.push(diagnostic(statement, labelSpan, "record-constructor-unknown-field", `record「${targetDefinition.name}」に field「${argument.key}」はありません。`, { record: targetDefinition.name, field: argument.key }));
      continue;
    }
    fields.push({
      field: field.identity,
      fieldName: field.name,
      labelSpan,
      value: argument.value,
      valueSpan,
      expectedType: field.type
    });
  }
  for (const issue of recordConstructorLocalArgumentIssues(fields, scanned.args)) {
    diagnostics.push(diagnostic(statement, issue.span, issue.code, issue.message));
  }
  if (targetDefinition) {
    for (const field of targetDefinition.fields) {
      if (!firstLabel.has(field.name)) {
        if (field.defaultInitializer || isDslOptionalValueType(field.type)) continue;
        diagnostics.push(diagnostic(statement, candidate.nameSpan, "record-constructor-missing-field", `record constructor「${targetDefinition.name}」に必須 field「${field.name}」がありません。`, { record: targetDefinition.name, field: field.name }));
      }
    }
  }
  if (targetLookup.kind === "external" && targetDefinition &&
      targetDefinition.statementId === expectedTypeReference.typeIdentity && diagnostics.length === diagnosticStart) {
    retainRecordImport(input, "constructor", targetLookup, statementIndex, candidate.nameSpan, candidate.name, targetDefinition.statementId);
  }
  return {
    constructor: {
      name: candidate.name,
      nameSpan: candidate.nameSpan,
      targetTypeIdentity: targetDefinition?.statementId ?? null,
      fields: targetDefinition
        ? targetDefinition.fields.flatMap((field) => {
            const supplied = fields.find((entry) => entry.field.fieldIndex === field.fieldIndex);
            if (supplied) return [supplied];
            return omittedRecordConstructorField(targetDefinition, field);
          })
        : fields
    },
    reference: null,
    collectionIndex: null
  };
};

export const analyzeRecordSemantics = (input: RecordSemanticAnalysisInput): RecordSemanticAnalysis => {
  // Own the proof for this strict analysis, never a preliminary or deferred lookup.
  const rows: AuthoredRecordImportUse[] | undefined = input.resolveExternalDefinition ? [] : undefined;
  if (rows) {
    input = { ...input };
    recordImportCollectors.set(input, rows);
  }
  const { statements, stableStatementIdByIndex } = input;
  const diagnostics: DslDiagnostic[] = [];
  const definitionsByStatementId = new Map<RecordTypeIdentity, RecordDefinitionSemantic>(input.externalDefinitions);
  const definitionsByStatementIndex = new Map<number, RecordDefinitionSemantic>();
  const valuesByStatementId = new Map<RecordValueIdentity, RecordValueSemantic>();
  const valuesByStatementIndex = new Map<number, RecordValueSemantic>();
  const moduleParameters: RecordModuleParameterSemantic[] = [];

  for (const [statementIndex, statement] of statements.entries()) {
    if (statement.kind !== "recordDefinition") continue;
    const localId = definitionIdAt(stableStatementIdByIndex, statementIndex, "record definition");
    const statementId = input.identityForDefinition?.(localId) ?? localId;
    const fields = statement.fields.flatMap((field, fieldIndex) =>
      field.type && field.typeSpan
        ? [{
            identity: { recordStatementId: statementId, fieldIndex },
            fieldIndex,
            name: field.name,
            type: field.type,
            nameSpan: field.nameSpan,
            typeSpan: field.typeSpan,
            ...(field.defaultInitializer ? { defaultInitializer: field.defaultInitializer } : {})
          }]
        : []
    );
    const computedFields = statement.computedFields?.flatMap((source, computedIndex): RecordComputedFieldSemantic[] => {
      const typeSpan = source.payloadSpans.type;
      if (!source.nameSpan || !typeSpan) return [];
      const fieldIndex = statement.fields.length + computedIndex;
      return [{ identity: { recordStatementId: statementId, fieldIndex }, fieldIndex,
        name: source.name, type: { kind: "number" }, nameSpan: source.nameSpan, typeSpan, source }];
    });
    const definition: RecordDefinitionSemantic = { statementId, statementIndex, name: statement.name, fields,
      ...(computedFields?.length ? { computedFields } : {}) };
    definitionsByStatementId.set(statementId, definition);
    definitionsByStatementIndex.set(statementIndex, definition);
    if (statement.enclosing) {
      diagnostics.push(diagnostic(statement, statement.keywordSpan, "record-definition-not-top-level", "record definition はトップレベルにのみ宣言できます。"));
    }
  }

  // Declaration parsing intentionally leaves nominal record references
  // unresolved. Enrich every record field, including references nested under
  // optional and array wrappers, with the same stable definition identity used
  // by record values and Module parameters before downstream member resolution.
  for (const definition of definitionsByStatementIndex.values()) {
    const statement = statements[definition.statementIndex];
    if (!statement || statement.kind !== "recordDefinition") continue;
    const resolveFieldType = (type: DslValueType, span: DslSpan): DslValueType => {
      if (type.kind === "record") {
        const reference = resolveRecordType(input, definitionsByStatementIndex, statement, definition.statementIndex, type, span, diagnostics);
        if (reference.typeIdentity) return { ...type, identity: reference.typeIdentity };
        // The declaration-level type resolver below owns the user-facing
        // diagnostic. Keep the unresolved source name here so it can still be
        // reported with the original field span.
        return type;
      }
      if (isDslOptionalValueType(type)) {
        const valueType = resolveFieldType(type.valueType, span);
        return valueType === type.valueType ? type : { ...type, valueType: valueType as typeof type.valueType };
      }
      if (isDslArrayValueType(type)) {
        const elementType = resolveFieldType(type.elementType, span);
        return elementType === type.elementType ? type : { ...type, elementType: elementType as typeof type.elementType };
      }
      return type;
    };
    const fields = definition.fields.map((field) => ({
      ...field,
      type: resolveFieldType(field.type, field.typeSpan)
    }));
    const enriched = { ...definition, fields };
    definitionsByStatementIndex.set(definition.statementIndex, enriched);
    definitionsByStatementId.set(definition.statementId, enriched);
  }

  const moduleParameterTypeByDefinitionAndIndex = new Map<string, RecordModuleParameterSemantic>();
  for (const [statementIndex, statement] of statements.entries()) {
    if (statement.kind !== "moduleDefinition") continue;
    if (rows) {
      // Array parameters are checked by the existing collection owner. Reuse
      // the nominal type role here only for the exact authored parameter name;
      // no new parameter semantics or diagnostics are introduced.
      for (const parameter of statement.parameters) {
        const type = dslRequiredValueTypeOf(parameter.valueType);
        const element = isDslArrayValueType(type) ? dslRequiredValueTypeOf(type.elementType) : null;
        if (element?.kind === "record" && parameter.typeSpan) {
          resolveRecordType(input, definitionsByStatementIndex, statement, statementIndex, element, parameter.typeSpan, []);
        }
      }
    }
    const recordParameters = statement.parameters
      .map((parameter, parameterIndex) => ({ parameter, parameterIndex }))
      .filter(({ parameter }) => parameter.recordTypeReference && parameter.typeSpan);
    if (recordParameters.length === 0) continue;
    const definitionStatementId = definitionIdAt(stableStatementIdByIndex, statementIndex, "module definition");
    for (const { parameter, parameterIndex } of recordParameters) {
      const recordTypeReference = parameter.recordTypeReference!;
      const typeSpan = parameter.typeSpan!;
      const typeReference = resolveRecordType(input, definitionsByStatementIndex, statement, statementIndex, recordTypeReference, typeSpan, diagnostics);
      if (parameter.defaultValue !== null) {
        diagnostics.push(diagnostic(statement, parameter.defaultSpan ?? typeSpan, "record-parameter-default-unsupported", "record 型 Module parameter に default は指定できません。"));
      }
      const semantic: RecordModuleParameterSemantic = {
        definitionStatementId,
        parameterIndex,
        name: parameter.name,
        typeReference,
        typeIdentity: typeReference.typeIdentity,
        ...(parameter.valueType ? { valueType: typeReference.typeIdentity ? dslValueTypeWithRecordIdentity(parameter.valueType, typeReference.typeIdentity) : parameter.valueType } : {})
      };
      moduleParameters.push(semantic);
      moduleParameterTypeByDefinitionAndIndex.set(`${definitionStatementId}:${parameterIndex}`, semantic);
    }
  }

  for (const [statementIndex, statement] of statements.entries()) {
    const recordTypeReference = statement.kind === "typedDeclaration"
      ? nominalRecordTypeOfDslValueType(dslRequiredValueTypeOf(statement.valueType))
      : null;
    if (statement.kind !== "typedDeclaration" || !recordTypeReference) continue;
    const statementId = definitionIdAt(stableStatementIdByIndex, statementIndex, "record value");
    const typeSpan = statement.payloadSpans.type ?? statement.nameSpan ?? statement.keywordSpan;
    const typeReference = resolveRecordType(
      input,
      definitionsByStatementIndex,
      statement,
      statementIndex,
      recordTypeReference,
      typeSpan,
      diagnostics
    );

    const resolvedValueType = statement.valueType && typeReference.typeIdentity
      ? dslValueTypeWithRecordIdentity(statement.valueType, typeReference.typeIdentity) : statement.valueType;
    const initializerSpan = statement.payloadSpans.initializer;
    let constructor: RecordConstructorSemantic | null = null;
    let reference: RecordValueReferenceSemantic | null = null;
    let valueExpression: RecordValueExpressionSemantic | null = null;
    if (initializerSpan) {
      const paddedInitializer = `${" ".repeat(initializerSpan.start)}${statement.initializer}`;
      const parsed = parseScalarExpression(paddedInitializer, initializerSpan, {
        allowOpaqueNamedCalls: true, rolePostfix: input.stagedAuthoredEndpoint
      });
      const dynamicCandidate = /^(?:if\s*\(|match\b|none\s*$)/.test(statement.initializer.trim()) || parsed.ast?.kind === "binary" && parsed.ast.operator === "??";
      if (dynamicCandidate) {
        for (const parseDiagnostic of parsed.diagnostics) {
          diagnostics.push(diagnostic(statement, parseDiagnostic.span, parseDiagnostic.code, parseDiagnostic.message));
        }
        let invalidRequiredValueCount = 0;
        const parseExpression = (
          node: ScalarExpressionAst,
          recordBinders: ReadonlyMap<string, RecordValueReferenceSemantic> = new Map(),
          expectedTypeForValue: DslValueType | null | undefined = resolvedValueType,
          checkBareReference = true
        ): RecordValueExpressionSemantic | null => {
          const raw = paddedInitializer.slice(node.span.start, node.span.end);
          if (node.kind === "valueIf") {
            const condition = parseScalarExpression(paddedInitializer, node.condition.span, { rolePostfix: input.stagedAuthoredEndpoint });
            for (const error of condition.diagnostics) diagnostics.push(diagnostic(statement, error.span, error.code, error.message));
            if (!condition.ast) return null;
            return {
              kind: "if",
              span: node.span,
              condition: condition.ast,
              thenBranch: parseExpression(node.thenBranch, recordBinders, expectedTypeForValue),
              elseBranch: node.elseBranch ? parseExpression(node.elseBranch, recordBinders, expectedTypeForValue) : null,
              ...(resolvedValueType ? { valueType: resolvedValueType } : {})
            };
          }
          if (node.kind === "valueMatch") {
            const scrutinee = parseScalarExpression(paddedInitializer, node.scrutinee.span, { rolePostfix: input.stagedAuthoredEndpoint });
            for (const error of scrutinee.diagnostics) diagnostics.push(diagnostic(statement, error.span, error.code, error.message));
            if (!scrutinee.ast) return null;
            const noneArm = node.arms.find(arm => !arm.choiceMarker && arm.label === "none" && !arm.binder);
            const someArm = node.arms.find(arm => !arm.choiceMarker && arm.label === "some" && arm.binder);
            // A record binder aliases the resolved whole scrutinee only in
            // its selected some arm. It never becomes a scalar binding.
            const authoredMember = node.scrutinee.kind === "referenceAccess" && node.scrutinee.receiver.kind === "reference" &&
              !node.scrutinee.receiver.localArgumentDotSpan && node.scrutinee.postfix.length === 1 &&
              node.scrutinee.postfix[0]?.kind === "member" && !node.scrutinee.postfix[0].optional;
            const scrutineeLeaf = (noneArm || someArm) && (node.scrutinee.kind === "reference" || authoredMember) ? analyzeRecordValueLeaf({
              statements, stableStatementIdByIndex, input, definitionsByStatementIndex, valuesByStatementIndex,
              moduleParameterTypeByDefinitionAndIndex, statement, statementIndex,
              initializer: paddedInitializer.slice(node.scrutinee.span.start, node.scrutinee.span.end),
              initializerSpan: node.scrutinee.span, expectedTypeReference: { ...typeReference, typeIdentity: null }, diagnostics: []
            }) : null;
            const indexExpression = scrutinee.ast.kind === "collectionIndex" ? scrutinee.ast
              : scrutinee.ast.kind === "referenceAccess" ? projectAuthoredCollectionIndex(scrutinee.ast) : null;
            const indexedScrutinee = (noneArm || someArm) && indexExpression
              ? { name: paddedInitializer.slice(indexExpression.span.start, indexExpression.span.end), span: indexExpression.span, targetTypeIdentity: null }
              : null;
            const optionalRecord = indexedScrutinee ? { reference: indexedScrutinee, valueType: undefined } : scrutineeLeaf?.reference && (isDslOptionalValueType(scrutineeLeaf.reference.valueType) ||
              // Qualified exports are resolved by the Module semantic owner.
              // Retain the arm binder until that owner checks its exact type.
              !scrutineeLeaf.reference.targetTypeIdentity &&
                (scrutineeLeaf.reference.deferredAuthoredModuleExport || scrutineeLeaf.reference.name.includes("::")))
              ? { reference: scrutineeLeaf.reference, valueType: scrutineeLeaf.reference.valueType } : null;
            return {
              kind: "match",
              span: node.span,
              scrutinee: indexExpression ?? scrutinee.ast,
              ...(optionalRecord ? { optionalRecordMatch: true as const } : {}),
              arms: node.arms.map((arm) => ({
                label: arm.label,
                labelSpan: arm.labelSpan,
                ...(arm.choiceMarker ? { choiceMarker: true } : {}),
                binder: arm.binder,
                binderSpan: arm.binderSpan,
                expression: parseExpression(arm.expression, optionalRecord && arm.label === "some" && arm.binder
                  ? new Map([...recordBinders, [arm.binder, { ...optionalRecord.reference, valueType: dslRequiredValueTypeOf(optionalRecord.valueType) ?? undefined, optionalMatchBinder: true as const }]])
                  : recordBinders, expectedTypeForValue)
              })),
              ...(resolvedValueType ? { valueType: resolvedValueType } : {})
            };
          }
          if (node.kind === "noneLiteral") {
            const requiredNone = requiredRecordNoneIssue(expectedTypeForValue, node.span);
            if (requiredNone) {
              invalidRequiredValueCount++;
              diagnostics.push(diagnostic(statement, requiredNone.span, requiredNone.code, requiredNone.message));
              return null;
            }
            return { kind: "none", span: node.span, ...(resolvedValueType ? { valueType: resolvedValueType } : {}) };
          }
          if (node.kind === "binary" && node.operator === "??") {
            const requiredType = dslRequiredValueTypeOf(expectedTypeForValue);
            // The existing coalesce contract requires an optional left and
            // its underlying required right. Use those contexts for literal
            // none admission only; the operands still infer their types via
            // the existing expression owner (no new bare-none inference).
            const leftExpectedType = isDslRecordValueType(requiredType)
              ? { kind: "optional" as const, valueType: requiredType } : expectedTypeForValue;
            const before = invalidRequiredValueCount;
            const left = parseExpression(node.left, undefined, leftExpectedType);
            // Direct coalesce operand types are already checked by the
            // existing coalesce rule. Nested if/match result arms still
            // inherit the required right-hand assignment context.
            const right = parseExpression(node.right, undefined, requiredType, false);
            if (invalidRequiredValueCount !== before) return null;
            const resultType = dslCoalesceResultType(left?.valueType ?? (left?.kind === "reference" ? left.reference.valueType : undefined), right?.valueType ?? (right?.kind === "reference" ? right.reference.valueType : undefined));
            const deferredLoop=(left?.kind==="reference"&&left.reference.deferredLoopMember)||(right?.kind==="reference"&&right.reference.deferredLoopMember);
            if (!resultType&&!deferredLoop) {
              diagnostics.push(diagnostic(statement, node.span, "coalesce-type-mismatch", "?? の record operands は optional な同一 nominal record 型と、その underlying record 型である必要があります。"));
              return null;
            }
            return {
              kind: "coalesce",
              span: node.span,
              left,
              right,
              ...(resultType?{valueType:resultType}:{})
            };
          }
          if (node.kind === "reference" && recordBinders.has(node.name)) {
            const reference = recordBinders.get(node.name)!;
            if (reference.targetTypeIdentity && reference.targetTypeIdentity !== typeReference.typeIdentity) {
              diagnostics.push(diagnostic(statement, node.span, "record-nominal-type-mismatch", "optional record binder の nominal record 型が一致しません。"));
              return null;
            }
            return { kind: "reference", span: node.span, reference: { ...reference, span: node.span }, valueType: reference.valueType };
          }
          const leaf = analyzeRecordValueLeaf({
            statements,
            stableStatementIdByIndex,
            input,
            definitionsByStatementIndex,
            valuesByStatementIndex,
            moduleParameterTypeByDefinitionAndIndex,
            statement,
            statementIndex,
            initializer: raw,
            initializerSpan: node.span,
            expectedTypeReference: typeReference,
            diagnostics
          });
          if (leaf.collectionIndex) return { kind: "collectionIndex", span: node.span, expression: leaf.collectionIndex, valueType: dslRequiredValueTypeOf(resolvedValueType) ?? undefined };
          if (leaf.constructor) return { kind: "constructor", span: node.span, constructor: leaf.constructor, valueType: dslRequiredValueTypeOf(resolvedValueType) ?? undefined };
          if (leaf.reference) {
            const expectedRecord = dslRequiredValueTypeOf(expectedTypeForValue);
            if (checkBareReference && isDslRecordValueType(expectedRecord) && requiredRecordReferenceNeedsResolution(
              leaf.reference.valueType, leaf.reference.targetTypeIdentity, expectedRecord.identity,
              isDslOptionalValueType(expectedTypeForValue)
            )) {
              invalidRequiredValueCount++;
              diagnostics.push(diagnostic(statement, leaf.reference.span, "record-reference-not-record",
                `optional record 参照「${leaf.reference.name}」を必須 record へ暗黙変換できません。`, { name: leaf.reference.name }));
              return null;
            }
            return { kind: "reference", span: node.span, reference: leaf.reference, valueType: leaf.reference.valueType };
          }
          return null;
        };
        const expression = parsed.ast?.kind === "valueIf" || parsed.ast?.kind === "valueMatch" || parsed.ast?.kind === "binary" && parsed.ast.operator === "??" || parsed.ast?.kind === "noneLiteral"
          ? parseExpression(parsed.ast)
          : null;
        // A statically invalid arm is not an executable Record value, even
        // if it would be inactive at runtime. Keep the exact Source errors.
        valueExpression = invalidRequiredValueCount ? null : expression;
      } else {
        const leaf = analyzeRecordValueLeaf({
          statements,
          stableStatementIdByIndex,
          input,
          definitionsByStatementIndex,
          valuesByStatementIndex,
          moduleParameterTypeByDefinitionAndIndex,
          statement,
          statementIndex,
          initializer: statement.initializer,
          initializerSpan,
          expectedTypeReference: typeReference,
          diagnostics
        });
        if (leaf.collectionIndex) {
          valueExpression = { kind: "collectionIndex", span: initializerSpan, expression: leaf.collectionIndex, valueType: resolvedValueType ?? undefined };
        } else {
          constructor = leaf.constructor;
          reference = leaf.reference;
        }
      }
    }

    const value: RecordValueSemantic = {
      statementId,
      statementIndex,
      name: statement.name,
      typeReference,
      typeIdentity: typeReference.typeIdentity,
      constructor,
      reference,
      valueExpression,
      ...(statement.valueType ? { declaredValueType: typeReference.typeIdentity ? dslValueTypeWithRecordIdentity(statement.valueType, typeReference.typeIdentity) : statement.valueType } : {})
    };
    valuesByStatementId.set(statementId, value);
    valuesByStatementIndex.set(statementIndex, value);
  }

  // Mandatory whole aliases already own the exact lexical target identity.
  // Finalize their declared types only after all source declarations exist.
  // Control-flow leaves retain their existing selected-expression semantics.
  for (const value of valuesByStatementId.values()) {
    const reference = value.reference;
    const target = reference?.targetValueStatementId
      ? valuesByStatementId.get(reference.targetValueStatementId) : undefined;
    if (!reference || !target) continue;
    const statement = statements[value.statementIndex];
    if (!statement) continue;
    if (!reference.targetTypeIdentity && target.typeIdentity && value.typeIdentity &&
        target.typeIdentity !== value.typeIdentity) {
      diagnostics.push(diagnostic(statement, reference.span, "record-nominal-type-mismatch",
        `参照「${reference.name}」の nominal record 型は宣言された型「${value.typeReference.sourceName}」と一致しません。`,
        { name: reference.name, expected: value.typeReference.sourceName }));
    }
    if (target.typeIdentity && target.typeIdentity === value.typeIdentity &&
        isDslOptionalValueType(target.declaredValueType) && !isDslOptionalValueType(value.declaredValueType)) {
      diagnostics.push(diagnostic(statement, reference.span, "record-reference-not-record",
        `optional record 参照「${reference.name}」を必須 record へ暗黙変換できません。`, { name: reference.name }));
    }
    const finalized = { ...value, reference: {
      ...reference, targetTypeIdentity: target.typeIdentity,
      ...(target.declaredValueType ? { valueType: target.declaredValueType } : {})
    } };
    valuesByStatementId.set(value.statementId, finalized);
    valuesByStatementIndex.set(value.statementIndex, finalized);
  }

  const registerInlineRecordMembers = (
    statementIndex: number, statement: Extract<DslStatement, { kind: "typedDeclaration" }>,
    typeReference: RecordTypeReferenceSemantic, recordType: DslValueType,
    owner: string, text: string, span: DslSpan
  ) => {
    const parsed = parseGeometryArrayExpression(text, span);
    let literalOrdinal = 0;
    const visit = (expression: GeometryArrayExpression, conditional=false): void => {
      if (expression.kind === "literal") {
        const ordinal = literalOrdinal++;
        for (const [index, member] of expression.members.entries()) {
          if (member.text.trimStart().startsWith("@") || member.text.trim() === "none") continue;
          const leaf = analyzeRecordValueLeaf({ statements, stableStatementIdByIndex, input, definitionsByStatementIndex, valuesByStatementIndex,
            moduleParameterTypeByDefinitionAndIndex, statement, statementIndex, initializer: member.text, initializerSpan: member.span,
            expectedTypeReference: typeReference, diagnostics });
          if (!leaf.constructor) continue;
          const statementId = inlineRecordCollectionMemberId(owner, ordinal, index);
          valuesByStatementId.set(statementId, { statementId, statementIndex, name: `${statement.name}[${index}]`, typeReference,
            typeIdentity: typeReference.typeIdentity, constructor: leaf.constructor, reference: null,
            valueExpression: { kind: "constructor", span: member.span, constructor: leaf.constructor, valueType: recordType },
            declaredValueType: recordType,
            inlineCollectionMember: { collectionStatementId: owner, literalOrdinal: ordinal, span: member.span, ...(conditional?{conditional:true as const}:{}) } });
        }
      } else if (expression.kind === "if") { visit(expression.thenBranch,true); if (expression.elseBranch) visit(expression.elseBranch,true); }
      else if (expression.kind === "match") for (const arm of expression.arms) visit(arm.expression,true);
      else if (expression.kind === "coalesce") { visit(expression.left,true); visit(expression.right,true); }
    };
    if (parsed.expression) visit(parsed.expression);
  };

  for (const [statementIndex, statement] of statements.entries()) {
    if (statement.kind !== "typedDeclaration") continue;
    const type = dslRequiredValueTypeOf(statement.valueType);
    const element = isDslArrayValueType(type) ? dslRequiredValueTypeOf(type.elementType) : null;
    if (!isDslArrayValueType(type) || element?.kind !== "record" || !statement.payloadSpans.initializer) continue;
    const span = statement.payloadSpans.initializer;
    const typeReference = resolveRecordType(input, definitionsByStatementIndex, statement, statementIndex, element, statement.payloadSpans.type ?? span, diagnostics);
    if (!typeReference.typeIdentity) continue;
    const typeIdentity = typeReference.typeIdentity;
    const recordType: DslValueType = { kind: "record", name: element.name, identity: typeIdentity };
    const owner = definitionIdAt(stableStatementIdByIndex, statementIndex, "record collection");
    const text = `${" ".repeat(span.start)}${statement.initializer}`;
    registerInlineRecordMembers(statementIndex, statement, typeReference, recordType, owner, text, span);
  }

  // Collection fields use the same nominal constructor owner as named arrays.
  // Iterating the canonical values also reaches nested constructor fields.
  for (const value of valuesByStatementId.values()) {
    const statement = statements[value.statementIndex];
    if (statement?.kind !== "typedDeclaration") continue;
    for (const field of value.constructor?.fields ?? []) {
      const type = dslRequiredValueTypeOf(field.expectedType);
      const element = isDslArrayValueType(type) ? dslRequiredValueTypeOf(type.elementType) : null;
      if (element?.kind !== "record" || !element.identity) continue;
      const typeReference: RecordTypeReferenceSemantic = {
        sourceName: element.name, span: field.valueSpan, typeIdentity: element.identity, resolution: "resolved"
      };
      const owner = `record-field-array:${encodeIdentityTuple([value.statementId, field.field.recordStatementId, String(field.field.fieldIndex)])}`;
      registerInlineRecordMembers(value.statementIndex, statement, typeReference, element, owner,
        `${" ".repeat(field.valueSpan.start)}${field.value}`, field.valueSpan);
    }
  }
  // A whole-Record alias has no scalar leaf of its own. Its mandatory
  // source dependency must be represented before any runtime projection,
  // including when the Record is never consumed.
  const recordAliasDependencies = [...valuesByStatementId.values()].flatMap(value => {
    const reference = value.reference ?? (value.valueExpression?.kind === "reference" ? value.valueExpression.reference : null);
    const to = reference?.targetValueStatementId;
    const target = to ? valuesByStatementId.get(to) : null;
    return reference && to && target && target.typeIdentity && target.typeIdentity === value.typeIdentity
      ? [{ from: value.statementId, to, span: reference.span }] : [];
  });
  const aliasByOwner = new Map(recordAliasDependencies.map(edge => [edge.from, edge]));
  const components = findDirectedDependencyComponents([...valuesByStatementId.keys()], id => {
    const edge = aliasByOwner.get(id);
    return edge ? [edge.to] : [];
  });
  for (const component of components) {
    if (!component.isCycle) continue;
    const cycleMembers: string[] = [];
    let member = component.ids[0]!;
    // These are mandatory single-owner alias edges. Use their actual
    // traversal order for the message, not the lexical SCC member order.
    do {
      cycleMembers.push(member);
      member = aliasByOwner.get(member)!.to;
    } while (member !== component.ids[0]);
    const names = cycleMembers.map(id => valuesByStatementId.get(id)!.name);
    // Report every participating authored declaration, not arbitrary
    // downstream consumers or a fabricated evaluation occurrence.
    for (const id of component.ids) {
      const value = valuesByStatementId.get(id)!;
      const edge = aliasByOwner.get(id)!;
      const statement = statements[value.statementIndex];
      if (statement) diagnostics.push(diagnostic(statement, edge.span, "dependency-cycle",
        `依存関係 cycle: ${names.join(" -> ")}`, { names: names.join(" -> ") }));
    }
  }
  const analysis = {
    definitionsByStatementId,
    definitionsByStatementIndex,
    valuesByStatementId,
    valuesByStatementIndex,
    moduleParameters,
    recordAliasDependencies,
    diagnostics
  };
  if (rows?.length) authoredRecordImportsByAnalysis.set(analysis, rows);
  return analysis;
};

export type RecordMemberResolution = {
  field: RecordFieldSemantic;
  fieldPath: readonly RecordFieldIdentity[];
  valueType: import("./dslValueTypes").DslValueType;
  property?: string;
  collectionIndex?: number;
  collectionFieldPath?: readonly RecordFieldIdentity[];
  type: ScalarExpressionType | null;
};

const recordPropertyParts = (property: string): { name: string; index: number | null }[] | null => {
  if (!property) return null;
  const parts = property.split(".");
  const parsed = parts.map((part) => {
    const match = /^([A-Za-z_][A-Za-z0-9_]*)(?:\[(\d+)\])?$/.exec(part);
    return match
      ? { name: match[1]!, index: match[2] === undefined ? null : Number(match[2]) }
      : null;
  });
  return parsed.every((part): part is { name: string; index: number | null } => part !== null) ? parsed : null;
};

export const resolveRecordMember = (
  recordDefinition: RecordDefinitionSemantic,
  definitionFor: (identity: RecordTypeIdentity) => RecordDefinitionSemantic | null | undefined,
  property: string,
  allowOptionalTraversal = false
): RecordMemberResolution | null => {
  const parts = recordPropertyParts(property);
  if (!parts) return null;
  let definition: RecordDefinitionSemantic | null = recordDefinition;
  let valueType: import("./dslValueTypes").DslValueType = { kind: "record", name: definition.name, identity: definition.statementId };
  const fieldPath: RecordFieldIdentity[] = [];
  let field: RecordFieldSemantic | null = null;
  let collectionIndex: number | undefined;
  let collectionFieldPath: readonly RecordFieldIdentity[] | undefined;
  let optionalTraversal = false;
  for (const [partIndex, part] of parts.entries()) {
    const optionalValueType = valueType as import("./dslValueTypes").DslValueType;
    if (isDslOptionalValueType(optionalValueType)) {
      if (!allowOptionalTraversal) return null;
      optionalTraversal = true;
      valueType = optionalValueType.valueType;
    }
    if (isDslRecordValueType(valueType)) {
      definition = partIndex === 0
        ? recordDefinition
        : definitionFor(valueType.identity ?? "") ?? null;
      if (!definition) return null;
      field = definition.fields.find((candidate) => candidate.name === part.name)
        ?? definition.computedFields?.find((candidate) => candidate.name === part.name) ?? null;
      if (!field) return null;
      fieldPath.push(field.identity);
      valueType = field.type;
      if (part.index !== null) {
        if (!isDslArrayValueType(valueType)) return null;
        valueType = valueType.elementType;
        collectionIndex = part.index;
        collectionFieldPath = [...fieldPath];
      }
    } else if (isDslArrayValueType(valueType)) {
      if (part.name !== "length" || part.index !== null || partIndex !== parts.length - 1) return null;
      return field
        ? { field, fieldPath, valueType, property: "length", type: { kind: "number" } }
        : null;
    } else if (isDslGeometryValueType(valueType)) {
      const geometryProperty = parts.slice(partIndex).map((candidate) => candidate.name + (candidate.index === null ? "" : `[${candidate.index}]`)).join(".");
      const type = numericGeometryPropertySupportedByStaticTarget(
        numericGeometryStaticTargetForModuleInterface(valueType.kind),
        geometryProperty
      ) ? { kind: "number" as const } : null;
      return field && type ? {
        field,
        fieldPath,
        valueType,
        property: geometryProperty,
        type,
        ...(collectionIndex !== undefined ? { collectionIndex, collectionFieldPath } : {})
      } : null;
    } else {
      return null;
    }
  }
  if (optionalTraversal && !isDslOptionalValueType(valueType)) valueType = { kind: "optional", valueType };
  return field ? {
    field,
    fieldPath,
    valueType,
    type: scalarExpressionTypeOfDslValueType(valueType),
    ...(collectionIndex !== undefined ? { collectionIndex, collectionFieldPath } : {})
  } : null;
};
