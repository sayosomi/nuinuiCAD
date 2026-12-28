import { valueForRangeSourceId } from "./geometryArraySemantics";
import { isDerivedPointKeyForGeometryCategory } from "../model/pointAnchors";
import { isGeometryDeclarationCategory } from "./dslConstructions";
import type { DslDiagnostic, DslSpan, DslStatement } from "./dslTypes";
import type { DslPhysicalSpan } from "./logicalStatementSourceMap";
import { parseDslAuthoredGeometryOperandReference, parseDslReferenceToken, parseDslSourceReference } from "./dslReferenceTokens";
import { coordinateComponent } from "./dslParameterSpanScanner";
import { geometryArrayCoordinateSource } from "./geometryArrayCoordinate";
import type { SourceLexicalLookupWithExternal } from "./sourceLexicalNamespaceIndex";
import { geometryArrayTypeOfModuleParameter } from "./geometryArraySourceAnnotations";
import { parseGeometryArrayExpression, type GeometryArrayExpression, type GeometryArrayLiteralMember } from "./geometryArrayExpression";
import {
  inlineGeometryArrayMemberIndexDiagnostic,
  resolveDslArrayExpression,
  resolveGeometryArrayExpression,
  type DslArrayLiteralValue,
  type DslArraySemanticValue,
  type DslArrayMemberResolution,
  type ResolveDslArrayExpressionInput,
  type ResolveDslArrayExpressionResult,
  type ResolveGeometryArrayExpressionResult,
  type GeometryArrayMemberResolution,
  type GeometryArraySemanticValue
} from "./geometryArraySemantics";
import type { DslArrayMappedValue, GeometryArrayMappedValue } from "./geometryArraySemantics";
import { geometryArrayTypeName, geometryArrayTypeOfDslValueType, isDslNonArrayValueTypeAssignable, type GeometryArrayType } from "./geometryArrayTypes";
import { moduleGeometryInterfaceTypeOf, moduleGeometryInterfaceTypeOfElement, type ModuleGeometryInterfaceType } from "./moduleGeometryInterfaces";
import {
  isDslArrayValueType,
  dslRequiredValueTypeOf,
  isDslGeometryValueType,
  isDslOptionalValueType,
  isDslScalarValueType,
  recordTypeReferenceOfDslValueType,
  scalarTypeOfDslValueType,
  type DslArrayValueType,
  type DslNonArrayValueType,
  type DslValueType
} from "./dslValueTypes";
import { resolveRecordMember, type RecordSemanticAnalysis } from "./recordSemanticAnalysis";
import { recordFieldContentsCollectionValueIdFor, recordValueCollectionIdFor } from "../scalars/recordScalarLowering";
import { parseScalarExpression } from "../scalars/expressionParser";
import { scanScalarSourceLiteral } from "../scalars/literalScanner";
import { isChoiceOptionMember } from "../scalars/scalarAssignability";
import { bindingIdForStableStatementId } from "../scalars/bindingCatalog";
import { immutableCarryCollectionValueId, sourceCarryStatementIdFor } from "../scalars/immutableCarryIdentity";
import type { TransformationStageSelection } from "./transformationRecipes";
import { encodeIdentityTuple } from "../document/identityTuple";

export type GeometryArraySourceTarget =
  | { kind: "geometryCarry"; bindingId: string; statementId: string; statementIndex: number; interfaceType: ModuleGeometryInterfaceType; pointKey?: string }
  | { kind: "geometry"; statementId: string; statementIndex: number; interfaceType: ModuleGeometryInterfaceType; pointKey?: string; stagePath?: readonly string[] }
  | { kind: "geometryValue"; statementId: string; statementIndex: number; interfaceType: ModuleGeometryInterfaceType; pointKey?: string; stagePath?: readonly string[] }
  | { kind: "moduleParameter"; definitionStatementId: string; parameterIndex: number; interfaceType: ModuleGeometryInterfaceType; pointKey?: string; stagePath?: readonly string[] }
  | { kind: "deferredModuleExport"; instanceStatementId: string; instanceStatementIndex: number; instanceName: string; exportName: string; interfaceType: ModuleGeometryInterfaceType; pointKey?: string; stagePath?: readonly string[]; referenceSpan: DslSpan; instanceSpan: DslSpan; memberSpan: DslSpan }
  | { kind: "coordinate"; source: string; operandValueId?: string };

export type GenericArraySourceTarget =
  | GeometryArraySourceTarget
  | { kind: "scalarExpression"; statementId: string; statementIndex: number }
  | { kind: "scalarValue"; statementId: string; statementIndex: number }
  | { kind: "scalarBinding"; bindingId: string }
  | { kind: "recordValue"; statementId: string; statementIndex: number }
  | { kind: "moduleParameterValue"; definitionStatementId: string; parameterIndex: number };

export type GenericArrayValueSemantic = {
  statementId: string;
  statementIndex: number;
  name: string;
  valueType: DslArrayValueType;
  declaredValueType: DslValueType;
  ownerModuleDefinitionStatementIndex: number | null;
  exported: boolean;
  value: DslArraySemanticValue<GenericArraySourceTarget> | null;
};

export type GenericArrayModuleParameterSemantic = {
  definitionStatementId: string;
  definitionStatementIndex: number;
  parameterIndex: number;
  name: string;
  valueType: DslArrayValueType;
  optional: boolean;
};

export type GeometryArrayValueSemantic = {
  statementId: string;
  statementIndex: number;
  name: string;
  type: GeometryArrayType;
  declaredValueType: DslValueType;
  ownerModuleDefinitionStatementIndex: number | null;
  exported: boolean;
  value: GeometryArraySemanticValue<GeometryArraySourceTarget> | null;
  /** Authored operand of a carry phase, not an independently named declaration. */
  carrySource?: { raw: string; span: DslSpan };
};

export type GeometryArrayModuleParameterSemantic = {
  definitionStatementId: string;
  definitionStatementIndex: number;
  parameterIndex: number;
  name: string;
  type: GeometryArrayType;
  optional: boolean;
};

export type GeometryArraySemanticAnalysis = {
  values: readonly GeometryArrayValueSemantic[];
  valuesByStatementId: ReadonlyMap<string, GeometryArrayValueSemantic>;
  valuesByStatementIndex: ReadonlyMap<number, GeometryArrayValueSemantic>;
  moduleParameters: readonly GeometryArrayModuleParameterSemantic[];
  moduleParametersBySlot: ReadonlyMap<string, GeometryArrayModuleParameterSemantic>;
  /** Generic non-geometry arrays share this owner; geometry entries remain in
   * the compatibility projection above for existing runtime consumers. */
  genericValues: readonly GenericArrayValueSemantic[];
  genericValuesByStatementId: ReadonlyMap<string, GenericArrayValueSemantic>;
  genericValuesByStatementIndex: ReadonlyMap<number, GenericArrayValueSemantic>;
  genericModuleParameters: readonly GenericArrayModuleParameterSemantic[];
  genericModuleParametersBySlot: ReadonlyMap<string, GenericArrayModuleParameterSemantic>;
  /** The geometry declaration resolver also owns anonymous immutable carry
   * operands. Callers preserve the actual authored position and phase ID. */
  resolveGeometryArrayExpressionAt: (input: {
    statementIndex: number;
    statementId: string;
    expectedValueType: DslValueType;
    expression: GeometryArrayExpression;
    expressionOffset?: number;
  }) => ResolveGeometryArrayExpressionResult<GeometryArraySourceTarget>;
  /** Reuse the declaration collection resolver at another source expression's
   * actual statement position and declared array type. */
  resolveGenericArrayExpressionAt: (input: {
    statementIndex: number;
    statementId: string;
    expectedValueType: DslValueType;
    expectedArrayType?: DslArrayValueType;
    expression: GeometryArrayExpression;
    expressionOffset?: number;
    /** A compiler scalar owner will typecheck every authored member. */
    deferScalarMemberTypes?: true;
  }) => ResolveDslArrayExpressionResult<GenericArraySourceTarget>;
  resolveTypedArrayLiteralAt: (input: {
    statementIndex: number;
    statementId: string;
    expectedType: DslArrayValueType;
    expectedValueType: DslValueType;
    literal: Extract<GeometryArrayExpression, { kind: "literal" }>;
    expressionOffset: number;
    allowPointCoordinates?: true;
  }) => ResolveDslArrayExpressionResult<GenericArraySourceTarget>;
  moduleArgumentCollectionLiteralsByStatementIndex: ReadonlyMap<number, ReadonlyMap<number, DslArrayLiteralValue<GenericArraySourceTarget>>>;
  stagedAuthoredEndpoint?: true;
  resolveGeometryStageSelection?: GeometryArraySemanticAnalysisInput["resolveGeometryStageSelection"];
  diagnostics: readonly DslDiagnostic[];
};

/** The shared declaration-backed view used by scalar property consumers. The
 * historical geometry projection and the generalized collection projection
 * remain separate for their existing runtime clients, but cardinality reads
 * use this one owner. */
export type DslCollectionValueSemantic =
  | GenericArrayValueSemantic
  | GeometryArrayValueSemantic;

export const collectionValueSemanticForStatement = (
  analysis: GeometryArraySemanticAnalysis,
  statementIndex: number
): DslCollectionValueSemantic | null =>
  analysis.genericValuesByStatementIndex.get(statementIndex) ??
  analysis.valuesByStatementIndex.get(statementIndex) ??
  null;

/** A finite candidate roster upper bound is different from a known
 * collection length. It must never be used as the selected runtime length. */
export type CollectionCardinalityMode = "exact" | "upper-bound";
export const collectionSemanticCardinality = (
  value: NonNullable<DslCollectionValueSemantic["value"]>,
  resolveSource: (valueId:string)=>number|null,
  mode:CollectionCardinalityMode = "exact"
):number|null=>{
  if(value.kind==="literal")return value.members.length;
  if(value.kind==="none")return mode==="upper-bound"?0:null;
  if(value.kind==="if"||value.kind==="match"||value.kind==="coalesce"){
    if(mode==="exact")return null;
    const branches=value.kind==="if"?[value.thenValue,value.elseValue]:value.kind==="match"?value.arms.map(arm=>arm.value):[value.left,value.right];
    const scrutineeId=value.kind==="match"?value.scrutinee?.references.find(reference=>reference.optionalCollectionMatch)?.optionalCollectionMatch?.collectionValueId:undefined;
    const lengths=branches.map((branch,index)=>{
      const binder=value.kind==="match"?value.arms[index]?.binderId:undefined;
      return collectionSemanticCardinality(branch,sourceId=>resolveSource(binder&&scrutineeId&&sourceId===binder?scrutineeId:sourceId),mode);
    });
    return lengths.every((length):length is number=>length!==null)?Math.max(0,...lengths):null;
  }
  return resolveSource(value.kind==="map"?value.sourceValueId:value.targetValueId);
};

const collectionCardinalityForValueId = (
  analysis: GeometryArraySemanticAnalysis,
  valueId:string,seen:ReadonlySet<string>,mode:CollectionCardinalityMode
):number|null=>{
  if(seen.has(valueId))return null;
  const value=analysis.genericValuesByStatementId.get(valueId)??analysis.valuesByStatementId.get(valueId);
  if(!value?.value)return null;
  return collectionSemanticCardinality(value.value,target=>collectionCardinalityForValueId(analysis,target,new Set([...seen,valueId]),mode),mode);
};
/** Resolve only statically-known literal/alias cardinality. Module parameter
 * and deferred export identities deliberately remain unresolved here. */
export const collectionLengthForValueId = (
  analysis:GeometryArraySemanticAnalysis,valueId:string,seen:ReadonlySet<string>=new Set()
):number|null=>collectionCardinalityForValueId(analysis,valueId,seen,"exact");
export const collectionSelectionUpperBoundForValueId=(
  analysis:GeometryArraySemanticAnalysis,valueId:string,seen:ReadonlySet<string>=new Set()
):number|null=>collectionCardinalityForValueId(analysis,valueId,seen,"upper-bound");

export type GeometryArraySemanticAnalysisInput = {
  stagedAuthoredEndpoint?: true;
  statements: readonly DslStatement[];
  stableStatementIdByIndex: ReadonlyMap<number, string>;
  resolveExternalRecordDefinition?: import("./recordSemanticAnalysis").RecordSemanticAnalysisInput["resolveExternalDefinition"];
  deferImportedTypes?: boolean;
  resolvePath: (statementIndex: number, path: ReturnType<typeof parseDslReferenceToken>) => SourceLexicalLookupWithExternal;
  /** Without an exact explicit slot this path cannot resolve a local public member. */
  explicitModuleExport?: (definitionIndex: number, name: string) => number | null | undefined;
  resolveGeneratedPart?: (head: import("./sourceLexicalNamespaceIndex").SourceLexicalDeclaration,
    member: string) => import("./sourceLexicalNamespaceIndex").SourceLexicalLookup;
  /** Uses the compiler's canonical transformation-stage resolver for source
   * geometry references. The property suffix remains unresolved until this
   * owner decides whether it is a stage, endpoint, or invalid property. */
  resolveGeometryStageSelection?: (input: {
    statementIndex: number;
    statementId: string;
    useStatementIndex: number;
    members: readonly string[];
  }) => TransformationStageSelection;
  recordSemanticAnalysis?: RecordSemanticAnalysis;
};

export const geometryArrayDeferredModuleExportId = (instanceStatementId: string, exportName: string) =>
  JSON.stringify(["module-array-export", instanceStatementId, exportName]);

export const parseGeometryArrayDeferredModuleExportId = (valueId: string): { instanceStatementId: string; exportName: string } | null => {
  try {
    const value = JSON.parse(valueId) as unknown;
    return Array.isArray(value) && value.length === 3 && value[0] === "module-array-export" && typeof value[1] === "string" && typeof value[2] === "string"
      ? { instanceStatementId: value[1], exportName: value[2] }
      : null;
  } catch {
    return null;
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
      segments.push({ from: segment.from + from - logicalStart, to: segment.from + to - logicalStart });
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
  presentation?: DslDiagnostic["presentation"]
): DslDiagnostic => {
  const physicalSpan = projectSpan(statement, span);
  return {
    severity: "error",
    line: statement.line,
    column: span.start + 1,
    code,
    message,
    presentation: presentation ?? { key: `diagnostic.${code}` },
    exactSpanOnly: true,
    ...(physicalSpan ? { physicalSpan } : {})
  };
};

const statementIdAt = (ids: ReadonlyMap<number, string>, statementIndex: number, owner: string) => {
  const id = ids.get(statementIndex);
  if (id === undefined) throw new Error(`geometryArraySemanticAnalysis: no stable statement identity for ${owner} at index ${statementIndex}`);
  return id;
};

export const geometryArrayModuleOwnerIndexOf = (statements: readonly DslStatement[], statementIndex: number): number | null => {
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

const offsetRangeBound = (bound: { text: string; span: DslSpan }, offset: number) => ({
  ...bound,
  span: { start: bound.span.start + offset, end: bound.span.end + offset }
});

const offsetExpression = (expression: GeometryArrayExpression, offset: number): GeometryArrayExpression =>
  expression.kind === "none"
    ? { ...expression, span: { start: expression.span.start + offset, end: expression.span.end + offset } }
    : expression.kind === "reference"
    ? { ...expression, span: { start: expression.span.start + offset, end: expression.span.end + offset } }
    : expression.kind === "valueFor"
      ? {
          ...expression,
          span: { start: expression.span.start + offset, end: expression.span.end + offset },
          binderSpan: { start: expression.binderSpan.start + offset, end: expression.binderSpan.end + offset },
          sourceSpan: { start: expression.sourceSpan.start + offset, end: expression.sourceSpan.end + offset },
          ...(expression.rangeSource ? { rangeSource: {
            min: offsetRangeBound(expression.rangeSource.min, offset),
            max: offsetRangeBound(expression.rangeSource.max, offset),
            step: offsetRangeBound(expression.rangeSource.step, offset)
          } } : {}),
          bodySpan: { start: expression.bodySpan.start + offset, end: expression.bodySpan.end + offset }
        }
    : expression.kind === "if"
      ? {
          ...expression,
          span: { start: expression.span.start + offset, end: expression.span.end + offset },
          conditionSpan: { start: expression.conditionSpan.start + offset, end: expression.conditionSpan.end + offset },
          thenBranch: offsetExpression(expression.thenBranch, offset),
          elseBranch: expression.elseBranch ? offsetExpression(expression.elseBranch, offset) : null
        }
      : expression.kind === "match"
        ? {
            ...expression,
            span: { start: expression.span.start + offset, end: expression.span.end + offset },
            scrutineeSpan: { start: expression.scrutineeSpan.start + offset, end: expression.scrutineeSpan.end + offset },
            arms: expression.arms.map((arm) => ({
              ...arm,
              labelSpan: { start: arm.labelSpan.start + offset, end: arm.labelSpan.end + offset },
              ...(arm.binderSpan ? { binderSpan: { start: arm.binderSpan.start + offset, end: arm.binderSpan.end + offset } } : {}),
              expression: offsetExpression(arm.expression, offset)
            }))
          }
        : expression.kind === "coalesce"
          ? {
              ...expression,
              span: { start: expression.span.start + offset, end: expression.span.end + offset },
              left: offsetExpression(expression.left, offset),
              right: offsetExpression(expression.right, offset)
            }
        : {
        ...expression,
        span: { start: expression.span.start + offset, end: expression.span.end + offset },
        members: expression.members.map((member) => ({
          ...member,
          span: { start: member.span.start + offset, end: member.span.end + offset }
        }))
        };

export const moduleParameterByName = (
  statements: readonly DslStatement[],
  stableStatementIdByIndex: ReadonlyMap<number, string>,
  statementIndex: number,
  name: string
): { definitionStatementId: string; definitionStatementIndex: number; parameterIndex: number; parameter: Extract<DslStatement, { kind: "moduleDefinition" }>["parameters"][number] } | null => {
  const ownerIndex = geometryArrayModuleOwnerIndexOf(statements, statementIndex);
  if (ownerIndex === null) return null;
  const owner = statements[ownerIndex];
  if (owner?.kind !== "moduleDefinition") return null;
  const parameterIndex = owner.parameters.findIndex((parameter) => parameter.name === name);
  if (parameterIndex < 0) return null;
  return {
    definitionStatementId: statementIdAt(stableStatementIdByIndex, ownerIndex, "module definition"),
    definitionStatementIndex: ownerIndex,
    parameterIndex,
    parameter: owner.parameters[parameterIndex]!
  };
};

const parsedSourceReference = (text: string) => {
  const parsed = parseDslSourceReference(text);
  return parsed.kind === "valid" ? parsed.reference : null;
};

const referencePath = (text: string) => {
  const reference = parsedSourceReference(text);
  if (!reference || reference.property || scanScalarSourceLiteral(text.trim())) return null;
  return parseDslReferenceToken(reference.pathText);
};

const coordinateMember = (text: string) => {
  const span = { start: 0, end: text.length };
  return coordinateComponent(text, span, "x") && coordinateComponent(text, span, "y") ? text.trim() : null;
};

const isLineEndpointPointKey = (value: string) => value === "start" || value === "end";

const scalarLiteralType = (kind: "number" | "string" | "boolean"): DslNonArrayValueType => ({ kind });

const recordTypeWithIdentity = (type: DslNonArrayValueType, identity: string | null): DslNonArrayValueType =>
  type.kind === "optional" && type.valueType.kind === "record" && identity
    ? { ...type, valueType: { ...type.valueType, identity } }
    : type.kind === "record" && identity ? { ...type, identity } : type;

const recordIdentityForType = (
  type: DslNonArrayValueType,
  statementIndex: number,
  recordSemanticAnalysis: RecordSemanticAnalysis | undefined,
  resolvePath: GeometryArraySemanticAnalysisInput["resolvePath"],
  resolveExternalDefinition?: GeometryArraySemanticAnalysisInput["resolveExternalRecordDefinition"]
): string | null => {
  if (type.kind === "optional") return recordIdentityForType(type.valueType as DslNonArrayValueType, statementIndex, recordSemanticAnalysis, resolvePath, resolveExternalDefinition);
  if (type.kind !== "record") return null;
  if (type.identity) return type.identity;
  const lookup = resolvePath(statementIndex, parseDslReferenceToken(type.name));
  if (lookup.kind === "external") return resolveExternalDefinition?.(lookup.member)?.statementId ?? null;
  if (lookup.kind === "resolved" && lookup.declaration.kind === "recordDefinition") {
    return recordSemanticAnalysis?.definitionsByStatementIndex.get(lookup.declaration.statementIndex)?.statementId ?? null;
  }
  return null;
};

const collectionMemberDiagnostic = (
  code: string,
  message: string,
  span: DslSpan,
  presentation?: DslDiagnostic["presentation"]
): DslArrayMemberResolution<GenericArraySourceTarget> => ({
  kind: "invalid",
  diagnostic: { code, message, span, presentation: presentation ?? { key: `diagnostic.${code}` } }
});

const arrayValueTypeOfParameter = (parameter: Extract<DslStatement, { kind: "moduleDefinition" }>["parameters"][number]): DslArrayValueType | null =>
  isDslArrayValueType(dslRequiredValueTypeOf(parameter.valueType)) && !isDslGeometryValueType((dslRequiredValueTypeOf(parameter.valueType) as DslArrayValueType).elementType)
    ? dslRequiredValueTypeOf(parameter.valueType) as DslArrayValueType
    : null;

export const analyzeGeometryArraySemantics = (input: GeometryArraySemanticAnalysisInput): GeometryArraySemanticAnalysis => {
  const { statements, stableStatementIdByIndex } = input;
  const diagnostics: DslDiagnostic[] = [];
  const values: GeometryArrayValueSemantic[] = [];
  const valuesByStatementId = new Map<string, GeometryArrayValueSemantic>();
  const valuesByStatementIndex = new Map<number, GeometryArrayValueSemantic>();
  const moduleParameters: GeometryArrayModuleParameterSemantic[] = [];
  const moduleParametersBySlot = new Map<string, GeometryArrayModuleParameterSemantic>();
  const genericValues: GenericArrayValueSemantic[] = [];
  const genericValuesByStatementId = new Map<string, GenericArrayValueSemantic>();
  const genericValuesByStatementIndex = new Map<number, GenericArrayValueSemantic>();
  const genericModuleParameters: GenericArrayModuleParameterSemantic[] = [];
  const genericModuleParametersBySlot = new Map<string, GenericArrayModuleParameterSemantic>();
  const moduleArgumentCollectionLiteralsByStatementIndex = new Map<number, Map<number, DslArrayLiteralValue<GenericArraySourceTarget>>>();

  // Whole-value iteration needs the exact public collection slot, not a
  // dotted string reinterpreted as a lexical path or a geometry property.
  const authoredWholeCollectionSource = (statementIndex: number, text: string) => {
    if (!input.stagedAuthoredEndpoint) return null;
    const reference = parseDslAuthoredGeometryOperandReference(text);
    const member = reference?.postfix?.[0];
    if (!reference || reference.postfix?.length !== 1 || member?.kind !== "member") return null;
    const receiver = input.resolvePath(statementIndex, reference.path);
    if (receiver.kind !== "resolved" || receiver.declaration.statement.kind !== "moduleInstance" ||
        geometryArrayModuleOwnerIndexOf(statements, receiver.declaration.statementIndex) !==
        geometryArrayModuleOwnerIndexOf(statements, statementIndex)) return { reference, selected: null };
    const definition = input.resolvePath(receiver.declaration.statementIndex,
      parseDslReferenceToken(receiver.declaration.statement.moduleName));
    if (definition.kind !== "resolved" || definition.declaration.statement.kind !== "moduleDefinition") {
      return { reference, selected: null, deferredValueId: definition.kind === "external"
        ? geometryArrayDeferredModuleExportId(receiver.declaration.statementId, member.name) : undefined };
    }
    const exported = input.explicitModuleExport?.(definition.declaration.statementIndex, member.name);
    const declaration = exported == null ? undefined : statements[exported];
    if (exported == null || declaration?.kind !== "typedDeclaration" ||
        !isDslArrayValueType(declaration.valueType)) {
      return { reference, selected: null };
    }
    return { reference, selected: { exported, valueId: geometryArrayDeferredModuleExportId(receiver.declaration.statementId, member.name) } };
  };

  const resolvedArrayRecordIdentity = (
    type: DslNonArrayValueType,
    statementIndex: number,
    statement: DslStatement,
    span: DslSpan
  ): string | null => {
    if (type.kind !== "record") return null;
    if (type.identity) return type.identity;
    const lookup = input.resolvePath(statementIndex, parseDslReferenceToken(type.name));
    if (lookup.kind === "external") {
      const definition = input.resolveExternalRecordDefinition?.(lookup.member);
      if (definition) return definition.statementId;
    }
    if (input.deferImportedTypes && type.name.includes("::")) return null;
    if (lookup.kind === "resolved" && lookup.declaration.kind === "recordDefinition") {
      return input.recordSemanticAnalysis?.definitionsByStatementIndex.get(lookup.declaration.statementIndex)?.statementId ?? null;
    }
    const code = lookup.kind === "forward"
      ? "record-type-forward-reference"
      : lookup.kind === "ambiguous"
        ? "record-type-ambiguous"
        : lookup.kind === "resolved"
          ? "record-type-not-record"
          : "record-type-undefined";
    const message = code === "record-type-forward-reference"
      ? `record 型「${type.name}」はこの位置より後で宣言されているため、まだ参照できません。`
      : code === "record-type-ambiguous"
        ? `record 型「${type.name}」は複数の宣言と一致するため一意に解決できません。`
        : code === "record-type-not-record"
          ? `型名「${type.name}」は record definition を参照していません。`
          : `未定義の record 型「${type.name}」を参照しています。`;
    diagnostics.push(diagnostic(statement, span, code, message, { key: `diagnostic.${code}`, parameters: { name: type.name } }));
    return null;
  };

  // Register the generalized collection namespace before resolving any
  // initializer, preserving source-order lookup while allowing later aliases
  // to resolve only through the existing lexical resolver.
  const recordCollectionReferenceFor = (statementIndex: number, sourceText: string): { targetValueId: string; valueType: DslValueType } | null => {
    const reference = parseDslSourceReference(sourceText.trim());
    if (reference.kind === "valid" && reference.reference.property !== null) {
      const source = reference.reference;
      const lookup = input.resolvePath(statementIndex, source.path);
      const recordValue = lookup.kind === "resolved" ? input.recordSemanticAnalysis?.valuesByStatementId.get(lookup.declaration.statementId) : undefined;
      const parameter = source.path.segments.length === 1
        ? moduleParameterByName(statements, stableStatementIdByIndex, statementIndex, source.path.segments[0]!) : null;
      const recordParameter = parameter ? input.recordSemanticAnalysis?.moduleParameters.find(p => p.definitionStatementId === parameter.definitionStatementId && p.parameterIndex === parameter.parameterIndex) : undefined;
      const identity = recordValue?.typeIdentity ?? recordParameter?.typeIdentity;
      const definition = identity ? input.recordSemanticAnalysis?.definitionsByStatementId.get(identity) : undefined;
      const member = definition ? resolveRecordMember(definition, id => input.recordSemanticAnalysis?.definitionsByStatementId.get(id), source.property!) : null;
      const base = recordValue ? recordValueCollectionIdFor([], recordValue.statementId)
        : recordParameter ? `${recordParameter.definitionStatementId}:parameter:${recordParameter.parameterIndex}` : null;
      if (base && member && !member.property && member.collectionIndex === undefined && isDslArrayValueType(dslRequiredValueTypeOf(member.valueType))) return {
        targetValueId: recordFieldContentsCollectionValueIdFor(base, member.fieldPath), valueType: member.valueType
      };
    }
    return null;
  };

  for (const [definitionStatementIndex, statement] of statements.entries()) {
    if (statement.kind !== "moduleDefinition") continue;
    const definitionStatementId = statementIdAt(stableStatementIdByIndex, definitionStatementIndex, "module definition");
    statement.parameters.forEach((parameter, parameterIndex) => {
      const valueType = arrayValueTypeOfParameter(parameter);
      if (!valueType) return;
      const requiredElement = dslRequiredValueTypeOf(valueType.elementType);
      const recordIdentity = requiredElement?.kind === "record"
        ? input.recordSemanticAnalysis?.moduleParameters.find((candidate) => candidate.definitionStatementId === definitionStatementId && candidate.parameterIndex === parameterIndex)?.typeIdentity
          ?? resolvedArrayRecordIdentity(requiredElement, definitionStatementIndex, statement, parameter.typeSpan ?? statement.keywordSpan)
        : null;
      const enrichedValueType: DslArrayValueType = {
        ...valueType,
        elementType: recordTypeWithIdentity(valueType.elementType, recordIdentity)
      };
      const semantic: GenericArrayModuleParameterSemantic = {
        definitionStatementId,
        definitionStatementIndex,
        parameterIndex,
        name: parameter.name,
        valueType: enrichedValueType,
        optional: isDslOptionalValueType(parameter.valueType)
      };
      genericModuleParameters.push(semantic);
      genericModuleParametersBySlot.set(`${definitionStatementId}:${parameterIndex}`, semantic);
      if (parameter.defaultValue !== null) {
        diagnostics.push(diagnostic(
          statement,
          parameter.defaultSpan ?? parameter.typeSpan ?? statement.keywordSpan,
          "array-parameter-default",
          "array 型 Module parameter に default は指定できません。"
        ));
      }
    });
  }

  for (const [statementIndex, statement] of statements.entries()) {
    if (statement.kind !== "typedDeclaration") continue;
    const declaredValueType = statement.valueType;
    if (!declaredValueType) continue;
    const requiredValueType = dslRequiredValueTypeOf(declaredValueType);
    if (!requiredValueType || !isDslArrayValueType(requiredValueType) || isDslGeometryValueType(requiredValueType.elementType)) continue;
    const statementId = statementIdAt(stableStatementIdByIndex, statementIndex, "array declaration");
    const semantic: GenericArrayValueSemantic = {
      statementId,
      statementIndex,
      name: statement.name,
      valueType: {
        ...requiredValueType,
        elementType: recordTypeWithIdentity(
          requiredValueType.elementType,
          dslRequiredValueTypeOf(requiredValueType.elementType)?.kind === "record"
            ? recordIdentityForType(requiredValueType.elementType, statementIndex, input.recordSemanticAnalysis, input.resolvePath, input.resolveExternalRecordDefinition)
            ?? resolvedArrayRecordIdentity(dslRequiredValueTypeOf(requiredValueType.elementType) as Extract<DslNonArrayValueType, { kind: "record" }>, statementIndex, statement, statement.payloadSpans.type ?? statement.nameSpan ?? statement.keywordSpan)
            : null
        )
      },
      declaredValueType,
      ownerModuleDefinitionStatementIndex: geometryArrayModuleOwnerIndexOf(statements, statementIndex),
      exported: Boolean(statement.exported),
      value: null
    };
    semantic.declaredValueType = isDslOptionalValueType(declaredValueType)
      ? { kind: "optional", valueType: semantic.valueType } : semantic.valueType;
    genericValues.push(semantic);
    genericValuesByStatementId.set(statementId, semantic);
    genericValuesByStatementIndex.set(statementIndex, semantic);
  }

  for (const [definitionStatementIndex, statement] of statements.entries()) {
    if (statement.kind !== "moduleDefinition") continue;
    const definitionStatementId = statementIdAt(stableStatementIdByIndex, definitionStatementIndex, "module definition");
    statement.parameters.forEach((parameter, parameterIndex) => {
      const type = geometryArrayTypeOfModuleParameter(parameter);
      if (!type) return;
      const semantic: GeometryArrayModuleParameterSemantic = {
        definitionStatementId,
        definitionStatementIndex,
        parameterIndex,
        name: parameter.name,
        type,
        optional: isDslOptionalValueType(parameter.valueType)
      };
      moduleParameters.push(semantic);
      moduleParametersBySlot.set(`${definitionStatementId}:${parameterIndex}`, semantic);
      if (parameter.defaultValue !== null) {
        diagnostics.push(diagnostic(
          statement,
          parameter.defaultSpan ?? parameter.typeSpan ?? statement.keywordSpan,
          "geometry-array-parameter-default",
          "geometry array 型 Module parameter に default は指定できません。"
        ));
      }
    });
  }

  const resolveGeometryArrayExpressionAt: GeometryArraySemanticAnalysis["resolveGeometryArrayExpressionAt"] = ({
    statementIndex,
    statementId,
    expectedValueType,
    expression: sourceExpression,
    expressionOffset = 0
  }) => {
    const type = geometryArrayTypeOfDslValueType(expectedValueType);
    const expression = expressionOffset === 0 ? sourceExpression : offsetExpression(sourceExpression, expressionOffset);
    if (!type) {
      return { value: null, valueType: null, diagnostics: [{
        code: "geometry-array-expression-expected-array",
        message: "geometry collection expression には declared geometry array type が必要です。",
        span: expression.span
      }] };
    }
    return resolveGeometryArrayExpression<GeometryArraySourceTarget>({
      bindingOwnerId: statementId,
      expectedType: type,
      expectedValueType,
      expression,
      resolveMember: (member): GeometryArrayMemberResolution<GeometryArraySourceTarget> => {
        const coordinate = coordinateMember(member.text);
        if (coordinate) {
          if (type.elementType !== "point") {
            return {
              kind: "invalid",
              diagnostic: {
                code: "geometry-array-member-type-mismatch",
                message: "coordinate point は point[] の member としてのみ使用できます。",
                presentation: {
                  key: "diagnostic.geometry-array-member-type-mismatch",
                  parameters: { member: member.text, expected: geometryArrayTypeName(type), actual: "point[]" }
                },
                span: member.span
              }
            };
          }
          return { kind: "resolved", value: { interfaceType: "point", target: geometryArrayCoordinateSource(coordinate, statementId, member.span.start)! } };
        }

        const authoredReference = input.stagedAuthoredEndpoint
          ? parseDslAuthoredGeometryOperandReference(member.text) : null;
        const firstPostfix = authoredReference?.postfix?.[0];
        const memberPostfix = firstPostfix?.kind === "member" ? firstPostfix : null;
        const authoredMember = authoredReference?.occurrenceIndex === null ? memberPostfix : null;
        const lexicalReference = authoredReference ? null : parsedSourceReference(member.text);
        const sourceReference = authoredReference ??
          (input.stagedAuthoredEndpoint && lexicalReference?.property ? null : lexicalReference);
        if (!sourceReference) {
          return {
            kind: "invalid",
            diagnostic: { code: "geometry-array-invalid-member", message: "geometry array member は geometry reference または coordinate point で指定してください。", span: member.span }
          };
        }
        const path = parseDslReferenceToken(sourceReference.pathText);
        if (path.segments.length === 0) {
          return {
            kind: "invalid",
            diagnostic: { code: "geometry-array-invalid-member", message: "geometry array member の参照が不正です。", span: member.span }
          };
        }
        const propertyMembers = sourceReference.property?.split(".") ?? [];
        const stageSelectionFor = (targetStatementIndex: number, targetStatementId: string) => {
          const selection = input.resolveGeometryStageSelection?.({
                statementIndex: targetStatementIndex,
                useStatementIndex: statementIndex,
                statementId: targetStatementId,
                members: propertyMembers
              }) ?? null;
          return propertyMembers.length === 0 && selection?.stagePath.length === 1 && selection.stagePath[0] === "final" ? null : selection;
        };
        const propertyPathFor = (selection: ReturnType<NonNullable<typeof input.resolveGeometryStageSelection>> | null) =>
          selection?.propertyPath ?? propertyMembers;
        const pointKeyFor = (propertyPath: readonly string[]) =>
          propertyPath.length === 1 && isLineEndpointPointKey(propertyPath[0]!) ? propertyPath[0] : undefined;
        const invalidPropertyFor = (propertyPath: readonly string[]) => propertyPath.length > 0 && !pointKeyFor(propertyPath);

        if (path.segments.length === 1 && !path.absolute) {
          const moduleParameter = moduleParameterByName(statements, stableStatementIdByIndex, statementIndex, path.segments[0]!);
          if (moduleParameter) {
            const arrayType = geometryArrayTypeOfModuleParameter(moduleParameter.parameter);
            if (arrayType) {
              return {
                kind: "invalid",
                diagnostic: { code: "geometry-array-nested-array", message: "geometry array を literal member として入れ子にすることはできません。", span: member.span }
              };
            }
            const interfaceType = moduleGeometryInterfaceTypeOf(moduleParameter.parameter.type);
            if (interfaceType) {
              // This target is singular. Reject authored suffixes it cannot
              // carry before lowering it to a bare parameter or an endpoint.
              const unsupportedSuffix = memberPostfix?.nameRange ??
                (input.stagedAuthoredEndpoint ? sourceReference.occurrenceRange : null);
              if (unsupportedSuffix) return {
                kind: "invalid",
                diagnostic: {
                  code: "geometry-array-invalid-member",
                  message: memberPostfix ? "geometry parameter に . member は指定できません。"
                    : "単体の geometry parameter に index は指定できません。",
                  span: { start: member.span.start + unsupportedSuffix.start, end: member.span.start + unsupportedSuffix.end }
                }
              };
              const stageSelection = stageSelectionFor(moduleParameter.definitionStatementIndex, moduleParameter.definitionStatementId);
              const propertyPath = propertyPathFor(stageSelection);
              const pointKey = pointKeyFor(propertyPath);
              if (invalidPropertyFor(propertyPath)) {
                const suffix = propertyPath.join(".");
                return {
                  kind: "invalid",
                  diagnostic: {
                    code: "geometry-array-member-type-mismatch",
                    message: `geometry parameter「${path.segments[0]}」の property「${suffix}」を解決できません。`,
                    presentation: {
                      key: "diagnostic.geometry-array-member-type-mismatch",
                      parameters: { member: member.text, expected: "point[] または geometry stage", actual: `${interfaceType}.${suffix}` }
                    },
                    span: member.span
                  }
                };
              }
              if (pointKey && interfaceType === "point") {
                return {
                  kind: "invalid",
                  diagnostic: {
                    code: "geometry-array-member-type-mismatch",
                    message: `geometry parameter「${path.segments[0]}」の derived point「${pointKey}」を point[] member として解決できません。`,
                    presentation: {
                      key: "diagnostic.geometry-array-member-type-mismatch",
                      parameters: { member: path.segments[0]!, expected: "point[]", actual: `${interfaceType}.${pointKey}` }
                    },
                    span: member.span
                  }
                };
              }
              if (pointKey) {
                return {
                  kind: "resolved",
                  value: {
                    interfaceType: "point",
                    target: {
                      kind: "moduleParameter",
                      definitionStatementId: moduleParameter.definitionStatementId,
                      parameterIndex: moduleParameter.parameterIndex,
                      interfaceType,
                      pointKey,
                      ...(stageSelection ? { stagePath: stageSelection.stagePath } : {})
                    }
                  }
                };
              }
              return {
                kind: "resolved",
                value: {
                  interfaceType,
                  target: {
                    kind: "moduleParameter",
                    definitionStatementId: moduleParameter.definitionStatementId,
                    parameterIndex: moduleParameter.parameterIndex,
                    interfaceType,
                    ...(stageSelection ? { stagePath: stageSelection.stagePath } : {})
                  }
                }
              };
            }
          }
        }

        const owner = input.resolvePath(statementIndex, path);
        const generatedPart = authoredMember && owner.kind === "resolved" && owner.declaration.kind === "extract"
          ? input.resolveGeneratedPart?.(owner.declaration, authoredMember.name) : undefined;
        const lookup = generatedPart ?? owner;
        const instance = (input.stagedAuthoredEndpoint
          ? authoredMember !== null && lookup.kind === "resolved"
          : lookup.kind === "invalidTraversal" && path.segments.length === 2 && lookup.segmentIndex === 1)
          && (lookup.kind === "resolved" || lookup.kind === "invalidTraversal")
          && lookup.declaration.statement.kind === "moduleInstance" ? lookup.declaration : null;
        if (instance?.statement.kind === "moduleInstance") {
          const definitionLookup = input.resolvePath(instance.statementIndex, parseDslReferenceToken(instance.statement.moduleName));
          const definitionIndex = definitionLookup.kind === "resolved" && definitionLookup.declaration.statement.kind === "moduleDefinition"
            ? definitionLookup.declaration.statementIndex : null;
          const exportName = authoredMember?.name ?? path.segments[1]!;
          const exportedIndex = definitionIndex === null ? null : input.explicitModuleExport?.(definitionIndex, exportName);
          if (exportedIndex != null) {
            const exported = statements[exportedIndex]!;
            const interfaceType = exported.kind === "typedDeclaration"
              ? isDslGeometryValueType(exported.valueType) ? exported.valueType.kind : null
              : moduleGeometryInterfaceTypeOfElement(exported);
            if (interfaceType) {
              const exportedId = statementIdAt(stableStatementIdByIndex, exportedIndex, "module geometry export");
              const stageSelection = stageSelectionFor(exportedIndex, exportedId);
              const propertyPath = propertyPathFor(stageSelection);
              const pointKey = pointKeyFor(propertyPath);
              if (!invalidPropertyFor(propertyPath) && !(pointKey && interfaceType === "point")) {
                return {
                  kind: "resolved",
                  value: {
                    interfaceType: pointKey ? "point" : interfaceType,
                    target: {
                      kind: "deferredModuleExport",
                      instanceStatementId: instance.statementId,
                      instanceStatementIndex: instance.statementIndex,
                      instanceName: instance.name,
                      exportName,
                      interfaceType,
                      ...(pointKey ? { pointKey } : {}),
                      ...(stageSelection ? { stagePath: stageSelection.stagePath } : {}),
                      referenceSpan: member.span,
                      instanceSpan: authoredMember
                        ? { start: member.span.start + sourceReference.pathRange.start, end: member.span.start + sourceReference.pathRange.end }
                        : member.span,
                      memberSpan: authoredMember
                        ? { start: member.span.start + authoredMember.nameRange.start, end: member.span.start + authoredMember.nameRange.end }
                        : member.span
                    }
                  }
                };
              }
            }
          }
        }
        // A dot suffix may not fall through to the bare lexical target,
        // including indexed forms not projected by either member carrier.
        if (memberPostfix && generatedPart?.kind !== "resolved") {
          return { kind: "invalid", diagnostic: {
            code: "geometry-array-invalid-member",
            message: "geometry array member は現在の公開 Module geometry または名前付き生成 part を参照していません。",
            span: authoredMember ? member.span
              : { start: member.span.start + memberPostfix.nameRange.start, end: member.span.start + memberPostfix.nameRange.end }
          } };
        }
        if (lookup.kind !== "resolved") {
          const message = lookup.kind === "forward"
            ? `geometry array member「${member.text}」はこの位置より後で宣言されています。`
            : lookup.kind === "ambiguous"
              ? `geometry array member 参照が曖昧です: ${member.text}`
              : `未解決の geometry array member です: ${member.text}`;
          return {
            kind: "invalid",
            diagnostic: {
              code: `geometry-array-member-${lookup.kind}`,
              message,
              presentation: {
                key: `diagnostic.geometry-array-member-${lookup.kind}`,
                parameters: { member: member.text }
              },
              span: member.span
            }
          };
        }
        const stageSelection = stageSelectionFor(lookup.declaration.statementIndex, lookup.declaration.statementId);
        const propertyPath = propertyPathFor(stageSelection);
        const pointKey = pointKeyFor(propertyPath);
        if (invalidPropertyFor(propertyPath)) {
          const suffix = propertyPath.join(".");
          return {
            kind: "invalid",
            diagnostic: {
              code: "geometry-array-member-type-mismatch",
              message: `geometry array member property「${suffix}」を解決できません。`,
              presentation: {
                key: "diagnostic.geometry-array-member-type-mismatch",
                parameters: { member: member.text, expected: "point[] または geometry stage", actual: suffix }
              },
              span: member.span
            }
          };
        }
        if (lookup.declaration.statement.kind === "typedDeclaration" && isDslGeometryValueType(lookup.declaration.statement.valueType)) {
          const declaredInterfaceType = lookup.declaration.statement.valueType.kind;
          if (pointKey && declaredInterfaceType === "point") {
            return {
              kind: "invalid",
              diagnostic: {
                code: "geometry-array-member-type-mismatch",
                message: `geometry value「${sourceReference.pathText}」の derived point「${pointKey}」を解決できません。`,
                presentation: { key: "diagnostic.geometry-array-member-type-mismatch", parameters: { member: member.text, expected: "point[]", actual: `${declaredInterfaceType}.${pointKey}` } },
                span: member.span
              }
            };
          }
          return {
            kind: "resolved",
            value: {
              interfaceType: pointKey ? "point" : declaredInterfaceType,
              target: {
                kind: "geometryValue",
                statementId: lookup.declaration.statementId,
                statementIndex: lookup.declaration.statementIndex,
                interfaceType: declaredInterfaceType,
                ...(pointKey ? { pointKey } : {}),
                ...(stageSelection ? { stagePath: stageSelection.stagePath } : {})
              }
            }
          };
        }
        if (lookup.declaration.kind === "carry" && lookup.declaration.statement.kind === "element") {
          const carry = lookup.declaration.statement.forCarries?.find(carry => carry.name === lookup.declaration.name);
          const type = dslRequiredValueTypeOf(carry?.valueType);
          if (type && isDslGeometryValueType(type)) return {
            kind: "resolved",
            value: {
              interfaceType: pointKey ? "point" : type.kind,
              target: { kind: "geometryCarry", bindingId: bindingIdForStableStatementId(lookup.declaration.statementId),
                statementId: lookup.declaration.statementId, statementIndex: lookup.declaration.statementIndex,
                interfaceType: type.kind, ...(pointKey ? { pointKey } : {}) }
            }
          };
        }
        const baseInterfaceType = moduleGeometryInterfaceTypeOfElement(lookup.declaration.statement);
        if (!baseInterfaceType) {
          return {
            kind: "invalid",
            diagnostic: {
              code: "geometry-array-member-not-geometry",
              message: `参照先「${member.text}」は geometry value ではありません。`,
              presentation: { key: "diagnostic.geometry-array-member-not-geometry", parameters: { member: member.text } },
              span: member.span
            }
          };
        }
        if (pointKey) {
          const targetStatement = lookup.declaration.statement;
          if (
            targetStatement.kind !== "element" ||
            !isGeometryDeclarationCategory(targetStatement.category) ||
            !isDerivedPointKeyForGeometryCategory(targetStatement.category, pointKey)
          ) {
            return {
              kind: "invalid",
              diagnostic: {
                code: "geometry-array-member-type-mismatch",
                message: `derived point「${pointKey}」を参照先「${sourceReference.pathText}」から解決できません。`,
                presentation: {
                  key: "diagnostic.geometry-array-member-type-mismatch",
                  parameters: { member: sourceReference.pathText, expected: "point[]", actual: `derived point ${pointKey}` }
                },
                span: member.span
              }
            };
          }
          return {
            kind: "resolved",
            value: {
              interfaceType: "point",
              target: {
                kind: "geometry",
                statementId: lookup.declaration.statementId,
                statementIndex: lookup.declaration.statementIndex,
                interfaceType: baseInterfaceType,
                pointKey,
                ...(stageSelection ? { stagePath: stageSelection.stagePath } : {})
              }
            }
          };
        }
        return {
          kind: "resolved",
          value: {
            interfaceType: baseInterfaceType,
            target: {
              kind: "geometry",
              statementId: lookup.declaration.statementId,
              statementIndex: lookup.declaration.statementIndex,
              interfaceType: baseInterfaceType,
              ...(stageSelection ? { stagePath: stageSelection.stagePath } : {})
            }
          }
        };
      },
      resolveOptionalCollectionMatchScrutinee: (sourceText, _sourceSpan, localBindings) => {
        const path = referencePath(sourceText);
        if (!path || path.segments.length === 0) return null;
        if (path.segments.length === 1 && !path.absolute) {
          if (localBindings?.some((binding) => binding.name === path.segments[0])) return null;
          const parameter = moduleParameterByName(statements, stableStatementIdByIndex, statementIndex, path.segments[0]!);
          const parameterType = parameter?.parameter.valueType;
          const requiredParameterType = dslRequiredValueTypeOf(parameterType);
          if (
            parameter &&
            isDslOptionalValueType(parameterType) &&
            requiredParameterType &&
            isDslArrayValueType(requiredParameterType) &&
            isDslGeometryValueType(requiredParameterType.elementType)
          ) {
            return {
              collectionValueId: `${parameter.definitionStatementId}:parameter:${parameter.parameterIndex}`,
              valueType: requiredParameterType
            };
          }
        }

        const lookup = input.resolvePath(statementIndex, path);
        let target = lookup.kind === "resolved"
          ? valuesByStatementIndex.get(lookup.declaration.statementIndex) ?? null
          : null;
        let collectionValueId = target?.statementId ?? null;
        if (
          !target &&
          lookup.kind === "invalidTraversal" &&
          lookup.declaration.kind === "moduleInstance" &&
          path.segments.length === 2 &&
          lookup.segmentIndex === 1
        ) {
          const instance = lookup.declaration.statement.kind === "moduleInstance" ? lookup.declaration.statement : null;
          const definitionLookup = instance
            ? input.resolvePath(lookup.declaration.statementIndex, parseDslReferenceToken(instance.moduleName))
            : null;
          if (instance && definitionLookup?.kind === "resolved" && definitionLookup.declaration.statement.kind === "moduleDefinition") {
            const exportedIndex = input.explicitModuleExport?.(definitionLookup.declaration.statementIndex, path.segments[1]!);
            target = exportedIndex != null ? valuesByStatementIndex.get(exportedIndex) ?? null : null;
            if (target) collectionValueId = geometryArrayDeferredModuleExportId(lookup.declaration.statementId, path.segments[1]!);
          }
        }
        const requiredValueType = target && isDslOptionalValueType(target.declaredValueType)
          ? dslRequiredValueTypeOf(target.declaredValueType)
          : null;
        return requiredValueType && isDslArrayValueType(requiredValueType) &&
          isDslGeometryValueType(requiredValueType.elementType) && collectionValueId
          ? { collectionValueId, valueType: requiredValueType }
          : null;
      },
      resolveArrayReference: (sourceText, sourceSpan, localBindings) => {
        const recordCollection = recordCollectionReferenceFor(statementIndex, sourceText);
        const recordCollectionType = recordCollection ? geometryArrayTypeOfDslValueType(recordCollection.valueType) : null;
        if (recordCollection && recordCollectionType) return { kind: "resolved", ...recordCollection, type: recordCollectionType };
        const authored = authoredWholeCollectionSource(statementIndex, sourceText);
        if (authored) {
          if (authored.deferredValueId) return { kind: "deferred", targetValueId: authored.deferredValueId };
          const selected = authored.selected;
          const target = selected ? valuesByStatementIndex.get(selected.exported) : undefined;
          return target && selected ? { kind: "resolved", targetValueId: selected.valueId, type: target.type, valueType: target.declaredValueType }
            : { kind: "invalid", diagnostic: { code: "geometry-array-reference-not-array", message: `公開 geometry array「${sourceText}」を解決できません。`, span: sourceSpan } };
        }
        const path = referencePath(sourceText);
        if (!path || path.segments.length === 0) {
          return { kind: "invalid", diagnostic: { code: "geometry-array-invalid-reference", message: "geometry array alias の参照が不正です。", span: sourceSpan } };
        }
        if (path.segments.length === 1 && !path.absolute) {
          const localBinding = [...(localBindings ?? [])].reverse().find((binding) => binding.name === path.segments[0]);
          if (localBinding) {
            const type = geometryArrayTypeOfDslValueType(localBinding.valueType);
            return type
              ? { kind: "resolved", targetValueId: localBinding.collectionValueId, type, valueType: localBinding.valueType }
              : { kind: "invalid", diagnostic: { code: "geometry-array-reference-not-array", message: `参照先「${sourceText}」は geometry array ではありません。`, span: sourceSpan } };
          }
          const moduleParameter = moduleParameterByName(statements, stableStatementIdByIndex, statementIndex, path.segments[0]!);
          if (moduleParameter) {
            const parameterType = geometryArrayTypeOfModuleParameter(moduleParameter.parameter);
            if (parameterType) {
              const valueType = { kind: "array" as const, elementType: { kind: parameterType.elementType as "point" | "line" | "path" } };
              return {
                kind: "resolved",
                targetValueId: `${moduleParameter.definitionStatementId}:parameter:${moduleParameter.parameterIndex}`,
                type: parameterType,
                valueType: isDslOptionalValueType(moduleParameter.parameter.valueType)
                  ? { kind: "optional", valueType }
                  : valueType
              };
            }
          }
        }
        const lookup = input.resolvePath(statementIndex, path);
        if (
          !input.stagedAuthoredEndpoint && lookup.kind === "invalidTraversal" &&
          lookup.declaration.kind === "moduleInstance" &&
          path.segments.length === 2 &&
          lookup.segmentIndex === 1
        ) {
          return {
            kind: "deferred",
            targetValueId: geometryArrayDeferredModuleExportId(lookup.declaration.statementId, path.segments[1]!)
          };
        }
        if (lookup.kind !== "resolved") {
          const message = lookup.kind === "forward"
            ? `geometry array「${sourceText}」はこの位置より後で宣言されています。`
            : lookup.kind === "ambiguous"
              ? `geometry array 参照が曖昧です: ${sourceText}`
              : `未解決の geometry array 参照です: ${sourceText}`;
          return {
            kind: "invalid",
            diagnostic: {
              code: `geometry-array-reference-${lookup.kind}`,
              message,
              presentation: {
                key: `diagnostic.geometry-array-reference-${lookup.kind}`,
                parameters: { reference: sourceText }
              },
              span: sourceSpan
            }
          };
        }
        if (lookup.declaration.kind === "carry" && lookup.declaration.statement.kind === "element") {
          const carry = lookup.declaration.statement.forCarries?.find((candidate) => candidate.name === lookup.declaration.name);
          const carryValueType = carry?.valueType;
          const carryType = geometryArrayTypeOfDslValueType(carryValueType);
          if (carry && carryValueType && carryType) {
            return {
              kind: "resolved",
              targetValueId: immutableCarryCollectionValueId(bindingIdForStableStatementId(lookup.declaration.statementId)),
              type: carryType,
              valueType: carryValueType
            };
          }
          return {
            kind: "invalid",
            diagnostic: {
              code: "geometry-array-reference-not-array",
              message: `参照先「${sourceText}」は geometry array ではありません。`,
              presentation: { key: "diagnostic.geometry-array-reference-not-array", parameters: { reference: sourceText } },
              span: sourceSpan
            }
          };
        }
        const target = valuesByStatementIndex.get(lookup.declaration.statementIndex);
        if (!target) {
          return {
            kind: "invalid",
            diagnostic: {
              code: "geometry-array-reference-not-array",
              message: `参照先「${sourceText}」は geometry array ではありません。`,
              presentation: { key: "diagnostic.geometry-array-reference-not-array", parameters: { reference: sourceText } },
              span: sourceSpan
            }
          };
        }
        return { kind: "resolved", targetValueId: target.statementId, type: target.type, valueType: target.declaredValueType };
      },
      resolveValueFor: (valueFor,branchPath) => {
        if (valueFor.rangeSource) {
          const binderId = `geometry-value-for-binder:${statementId}${branchPath.length?":nested:"+encodeIdentityTuple(branchPath):""}`;
          return { kind: "resolved", value: {
            kind: "map",
            type,
            sourceValueId: valueForRangeSourceId(binderId),
            rangeSource: valueFor.rangeSource,
            sourceElementType: "number",
            resultElementType: type.elementType,
            binderId,
            binder: valueFor.binder,
            binderSpan: valueFor.binderSpan,
            sourceSpan: valueFor.sourceSpan,
            bodySpan: valueFor.bodySpan,
            sourceOrder: statementIndex
          } };
        }
        const authored = authoredWholeCollectionSource(statementIndex, valueFor.sourceText);
        const sourcePath = authored?.reference.path ?? referencePath(valueFor.sourceText);
        if (!sourcePath || sourcePath.segments.length === 0) {
          return {
            kind: "invalid",
            diagnostic: {
              code: "geometry-array-value-for-source-invalid",
              message: "value-for の source には whole-value geometry collection reference が必要です。",
              span: valueFor.sourceSpan,
              presentation: { key: "diagnostic.geometry-array-value-for-source-invalid", parameters: { source: valueFor.sourceText } }
            }
          };
        }
        let sourceValueId = authored?.selected?.valueId ?? null;
        let sourceType = authored?.selected ? valuesByStatementIndex.get(authored.selected.exported)?.type ?? null : null;
        if (!authored && sourcePath.segments.length === 1 && !sourcePath.absolute) {
          const parameter = moduleParameterByName(statements, stableStatementIdByIndex, statementIndex, sourcePath.segments[0]!);
          if (parameter) {
            sourceType = geometryArrayTypeOfModuleParameter(parameter.parameter);
            sourceValueId = sourceType ? `${parameter.definitionStatementId}:parameter:${parameter.parameterIndex}` : null;
          }
        }
        const lookup = sourceType || authored ? null : input.resolvePath(statementIndex, sourcePath);
        if (!input.stagedAuthoredEndpoint && !sourceType && lookup?.kind === "invalidTraversal" && lookup.declaration.kind === "moduleInstance" && sourcePath.segments.length === 2 && lookup.segmentIndex === 1) {
          const definitionLookup = input.resolvePath(lookup.declaration.statementIndex, parseDslReferenceToken(lookup.declaration.statement.kind === "moduleInstance" ? lookup.declaration.statement.moduleName : ""));
          if (definitionLookup.kind === "resolved" && definitionLookup.declaration.statement.kind === "moduleDefinition") {
            const exportedIndex = input.explicitModuleExport?.(definitionLookup.declaration.statementIndex, sourcePath.segments[1]!);
            const exported = exportedIndex != null ? valuesByStatementIndex.get(exportedIndex) : null;
            sourceType = exported?.type ?? null;
            sourceValueId = geometryArrayDeferredModuleExportId(lookup.declaration.statementId, sourcePath.segments[1]!);
          }
        }
        if (!sourceType && lookup?.kind === "resolved") {
          if (lookup.declaration.kind === "carry" && lookup.declaration.statement.kind === "element") {
            const carry = lookup.declaration.statement.forCarries?.find((candidate) => candidate.name === lookup.declaration.name);
            sourceType = geometryArrayTypeOfDslValueType(carry?.valueType);
            sourceValueId = sourceType
              ? immutableCarryCollectionValueId(bindingIdForStableStatementId(lookup.declaration.statementId))
              : null;
          } else {
            const target = valuesByStatementIndex.get(lookup.declaration.statementIndex);
            sourceType = target?.type ?? null;
            sourceValueId = target?.statementId ?? null;
          }
        }
        if (!sourceType || !sourceValueId) {
          const code = lookup?.kind === "forward" ? "geometry-array-value-for-source-forward" : "geometry-array-value-for-source-invalid";
          return {
            kind: "invalid",
            diagnostic: {
              code,
              message: `value-for source「${valueFor.sourceText}」は解決できない geometry collection です。`,
              span: valueFor.sourceSpan,
              presentation: { key: `diagnostic.${code}`, parameters: { source: valueFor.sourceText } }
            }
          };
        }
        const mapped: GeometryArrayMappedValue = {
          kind: "map",
          type,
          sourceValueId,
          ...(lookup?.kind === "resolved" && lookup.declaration.kind === "carry" ? { sourceIsImmutableCarry: true } : {}),
          sourceElementType: sourceType.elementType,
          resultElementType: type.elementType,
          binderId: `geometry-value-for-binder:${statementId}${branchPath.length?":nested:"+encodeIdentityTuple(branchPath):""}`,
          binder: valueFor.binder,
          binderSpan: valueFor.binderSpan,
          sourceSpan: valueFor.sourceSpan,
          bodySpan: valueFor.bodySpan,
          sourceOrder: statementIndex
        };
        return { kind: "resolved", value: mapped };
      }
    });
  };

  // Ordinary declarations and anonymous carry-phase operands share one
  // geometry collection resolver, preserving their authored position/owner.
  const geometrySources: {
    statementIndex: number;
    statementId: string;
    name: string;
    declaredValueType: DslValueType;
    raw: string;
    span: DslSpan | undefined;
    exported: boolean;
    carrySource?: true;
    parsed?: ReturnType<typeof parseGeometryArrayExpression>;
  }[] = [];
  // The parser's exact direct owner and target name identify the update.
  // Index once; multiple independent carry clauses must not rescan the
  // entire document or accidentally select a nested loop's next.
  const nextsByOwner = new Map<number, Map<string, { next: Extract<DslStatement, {kind:"next"}>; index:number }[]>>();
  for (const [index,next] of statements.entries()) {
    if (next.kind !== "next" || next.enclosing?.statementIndex === undefined) continue;
    const owner = next.enclosing.statementIndex;
    const byName = nextsByOwner.get(owner) ?? new Map();
    const rows = byName.get(next.name) ?? [];
    rows.push({next,index});
    byName.set(next.name,rows);
    nextsByOwner.set(owner,byName);
  }
  for (const [statementIndex, statement] of statements.entries()) {
    if (statement.kind === "typedDeclaration" && statement.valueType && geometryArrayTypeOfDslValueType(statement.valueType)) {
      geometrySources.push({ statementIndex, statementId: statementIdAt(stableStatementIdByIndex, statementIndex, "geometry-array declaration"),
        name: statement.name, declaredValueType: statement.valueType, raw: statement.initializer, span: statement.payloadSpans.initializer, exported: statement.exported });
    }
    if (statement.kind !== "element" || statement.type !== "forGroup") continue;
    for (const [ordinal, clause] of (statement.forCarries ?? []).entries()) {
      if (!clause.valueType || !geometryArrayTypeOfDslValueType(clause.valueType)) continue;
      const nexts = nextsByOwner.get(statementIndex)?.get(clause.name);
      if (nexts?.length !== 1) continue;
      const { next,index } = nexts[0]!;
      const ownerId = statementIdAt(stableStatementIdByIndex, statementIndex, "geometry-array carry owner");
      const id = immutableCarryCollectionValueId(bindingIdForStableStatementId(sourceCarryStatementIdFor(ownerId,ordinal)));
      for (const phase of [{ statementIndex, statementId: `${id}:initializer`, raw: clause.initializer, span: clause.initializerSpan },
        { statementIndex: index, statementId: `${id}:next`, raw: next.expression, span: next.expressionSpan }]) {
        const parsed = parseGeometryArrayExpression(phase.raw, undefined, input.stagedAuthoredEndpoint);
        if (!parsed.expression || !["if","match","coalesce"].includes(parsed.expression.kind)) continue;
        geometrySources.push({ ...phase, name: clause.name, declaredValueType: clause.valueType, exported: false, carrySource: true, parsed });
      }
    }
  }
  for (const source of geometrySources.sort((left,right) => left.statementIndex - right.statementIndex)) {
    const { statementIndex, statementId, declaredValueType } = source;
    const statement = statements[statementIndex]!;
    const requiredValueType = dslRequiredValueTypeOf(declaredValueType);
    const type = requiredValueType && isDslArrayValueType(requiredValueType) && isDslGeometryValueType(requiredValueType.elementType)
      ? { kind: "geometryArray" as const, elementType: requiredValueType.elementType.kind as ModuleGeometryInterfaceType }
      : null;
    if (!type) continue;
    const initializerSpan = source.span;
    const ownerModuleDefinitionStatementIndex = geometryArrayModuleOwnerIndexOf(statements, statementIndex);
    const semantic: GeometryArrayValueSemantic = {
      statementId, statementIndex, name: source.name, type, declaredValueType, ownerModuleDefinitionStatementIndex,
      exported: source.exported, value: null,
      ...(source.carrySource && initializerSpan ? {carrySource: {raw: source.raw, span: initializerSpan}} : {})
    };
    values.push(semantic);
    valuesByStatementId.set(statementId, semantic);
    if (!source.carrySource) valuesByStatementIndex.set(statementIndex, semantic);
    if (!initializerSpan) continue;

    const parsed = source.parsed ?? parseGeometryArrayExpression(source.raw, undefined, input.stagedAuthoredEndpoint);
    for (const issue of parsed.diagnostics) {
      const span = { start: issue.span.start + initializerSpan.start, end: issue.span.end + initializerSpan.start };
      diagnostics.push(diagnostic(statement, span, issue.code, issue.message));
    }
    if (!parsed.expression || parsed.diagnostics.length > 0) continue;
    const resolved = resolveGeometryArrayExpressionAt({
      statementIndex,
      statementId,
      expectedValueType: declaredValueType,
      expression: parsed.expression,
      expressionOffset: initializerSpan.start
    });
    for (const issue of resolved.diagnostics) diagnostics.push(diagnostic(statement, issue.span, issue.code, issue.message, issue.presentation));
    semantic.value = resolved.value;
  }

  const resolveGenericArrayMember = (
    statementIndex: number,
    statementId: string,
    expectedElement: DslNonArrayValueType,
    member: GeometryArrayLiteralMember,
    localBindings?: readonly { name: string; bindingId: string }[]
  ): DslArrayMemberResolution<GenericArraySourceTarget> => {
    const requiredElement = dslRequiredValueTypeOf(expectedElement);
    const parsedExpression = parseScalarExpression(member.text, { start: 0, end: member.text.length }, {
      rolePostfix: input.stagedAuthoredEndpoint
    });
    const ast = parsedExpression.ast;
    if (ast?.kind === "noneLiteral" && isDslOptionalValueType(expectedElement)) {
      return { kind: "resolved", value: { elementType: expectedElement, target: { kind: "scalarValue", statementId, statementIndex } } };
    }
    const literalType = ast?.kind === "numberLiteral" ? scalarLiteralType("number")
      : ast?.kind === "booleanLiteral" ? scalarLiteralType("boolean")
      : ast?.kind === "stringLiteral" ? scalarLiteralType("string")
      : ast?.kind === "unresolvedChoiceLiteral" && requiredElement?.kind === "choice" && isChoiceOptionMember(requiredElement, ast.raw)
        ? requiredElement : null;
    if (literalType && isDslNonArrayValueTypeAssignable(literalType, expectedElement)) {
      return { kind: "resolved", value: { elementType: literalType, target: { kind: "scalarValue", statementId, statementIndex } } };
    }
    if (literalType || ast?.kind === "noneLiteral" || ast?.kind === "unresolvedChoiceLiteral") {
      return collectionMemberDiagnostic(
        "array-member-type-mismatch",
        `array member「${member.text}」の型が宣言型と一致しません。`,
        member.span,
        { key: "diagnostic.array-member-type-mismatch", parameters: { member: member.text } }
      );
    }

    if (requiredElement?.kind === "record") {
      const value = [...(input.recordSemanticAnalysis?.valuesByStatementId.values() ?? [])].find(value =>
        value.inlineCollectionMember?.collectionStatementId === statementId && value.inlineCollectionMember.span.start === member.span.start && value.inlineCollectionMember.span.end === member.span.end
      );
      if (value?.typeIdentity) return { kind: "resolved", value: {
        elementType: { ...requiredElement, identity: value.typeIdentity },
        target: { kind: "recordValue", statementId: value.statementId, statementIndex }
      } };
    }
    const scalarType = scalarTypeOfDslValueType(expectedElement);
    if (scalarType && ast && parsedExpression.diagnostics.length === 0 && ast.kind !== "reference" && ast.kind !== "geometryProperty") {
      return { kind: "resolved", value: { elementType: expectedElement, target: { kind: "scalarExpression", statementId, statementIndex } } };
    }
    const sourceReference = parsedSourceReference(member.text);
    if (!sourceReference) return collectionMemberDiagnostic("array-invalid-member", "array member は scalar/geometry/record reference または scalar literal で指定してください。", member.span);
    const path = parseDslReferenceToken(sourceReference.pathText);
    if (path.segments.length === 0) return collectionMemberDiagnostic("array-invalid-member", "array member の参照が不正です。", member.span);
    if (!path.absolute && path.segments.length === 1) {
      const localBinding = [...(localBindings ?? [])].reverse().find((candidate) => candidate.name === path.segments[0]);
      if (localBinding) {
        if (!isDslScalarValueType(expectedElement)) {
          return collectionMemberDiagnostic(
            "array-member-type-mismatch",
            "optional match binder は scalar array member にのみ使用できます。",
            member.span
          );
        }
        return {
          kind: "resolved",
          value: { elementType: expectedElement, target: { kind: "scalarBinding", bindingId: localBinding.bindingId } }
        };
      }
    }
    if (path.segments.length === 1 && !path.absolute) {
      const moduleParameter = moduleParameterByName(statements, stableStatementIdByIndex, statementIndex, path.segments[0]!);
      if (moduleParameter) {
        if (isDslArrayValueType(moduleParameter.parameter.valueType)) return collectionMemberDiagnostic("nested-array-member", "配列を array literal member として入れ子にすることはできません。", member.span);
        if (moduleParameter.parameter.valueType) {
          const actual = recordTypeWithIdentity(
            moduleParameter.parameter.valueType,
            moduleParameter.parameter.valueType.kind === "record"
              ? input.recordSemanticAnalysis?.moduleParameters.find((candidate) => candidate.definitionStatementId === moduleParameter.definitionStatementId && candidate.parameterIndex === moduleParameter.parameterIndex)?.typeIdentity ?? null
              : null
          );
          return { kind: "resolved", value: { elementType: actual, target: { kind: "moduleParameterValue", definitionStatementId: moduleParameter.definitionStatementId, parameterIndex: moduleParameter.parameterIndex } } };
        }
      }
    }
    const lookup = input.resolvePath(statementIndex, path);
    if (lookup.kind !== "resolved") {
      const message = lookup.kind === "forward"
        ? `array member「${member.text}」はこの位置より後で宣言されています。`
        : lookup.kind === "ambiguous"
          ? `array member 参照が曖昧です: ${member.text}`
          : `未解決の array member です: ${member.text}`;
      return collectionMemberDiagnostic(
        `array-member-${lookup.kind}`,
        message,
        member.span,
        { key: `diagnostic.array-member-${lookup.kind}`, parameters: { member: member.text } }
      );
    }
    const target = lookup.declaration;
    if (target.statement.kind === "typedDeclaration") {
      if (isDslArrayValueType(target.statement.valueType)) return collectionMemberDiagnostic("nested-array-member", "配列を array literal member として入れ子にすることはできません。", member.span);
      if (!target.statement.valueType) {
        return collectionMemberDiagnostic(
          "array-member-invalid-type",
          `参照先「${member.text}」の型を解決できません。`,
          member.span,
          { key: "diagnostic.array-member-invalid-type", parameters: { member: member.text } }
        );
      }
      const actual = recordTypeWithIdentity(
        target.statement.valueType,
        dslRequiredValueTypeOf(target.statement.valueType)?.kind === "record" ? input.recordSemanticAnalysis?.valuesByStatementIndex.get(target.statementIndex)?.typeIdentity ?? null : null
      );
      const targetKind = dslRequiredValueTypeOf(actual)?.kind === "record" ? "recordValue" : isDslGeometryValueType(actual) ? "geometryValue" : "scalarValue";
      const targetValue = targetKind === "recordValue"
        ? { kind: "recordValue" as const, statementId: target.statementId, statementIndex: target.statementIndex }
        : targetKind === "geometryValue"
          ? { kind: "geometryValue" as const, statementId: target.statementId, statementIndex: target.statementIndex, interfaceType: actual.kind as ModuleGeometryInterfaceType }
          : { kind: "scalarValue" as const, statementId: target.statementId, statementIndex: target.statementIndex };
      return { kind: "resolved", value: { elementType: actual, target: targetValue } };
    }
    const interfaceType = moduleGeometryInterfaceTypeOfElement(target.statement);
    if (interfaceType) {
      const geometryType: DslNonArrayValueType = { kind: interfaceType };
      return { kind: "resolved", value: { elementType: geometryType, target: { kind: "geometry", statementId: target.statementId, statementIndex: target.statementIndex, interfaceType } } };
    }
    const recordValue = input.recordSemanticAnalysis?.valuesByStatementIndex.get(target.statementIndex);
    if (recordValue?.typeIdentity) {
      const recordType: DslNonArrayValueType = { kind: "record", name: recordValue.typeReference.sourceName, identity: recordValue.typeIdentity };
      return { kind: "resolved", value: { elementType: recordType, target: { kind: "recordValue", statementId: target.statementId, statementIndex: target.statementIndex } } };
    }
    return collectionMemberDiagnostic(
      "array-member-not-value",
      `参照先「${member.text}」は array member に使用できる value ではありません。`,
      member.span,
      { key: "diagnostic.array-member-not-value", parameters: { member: member.text } }
    );
  };

  // Typed argument literals use their already-bound parameter schema. The
  // declaration-oriented generic expression route excludes geometry arrays.
  const resolveTypedArrayLiteralAt: GeometryArraySemanticAnalysis["resolveTypedArrayLiteralAt"] = ({
    statementIndex, statementId, expectedType, expectedValueType, literal, expressionOffset, allowPointCoordinates
  }) => resolveDslArrayExpression<GenericArraySourceTarget>({
    bindingOwnerId: statementId,
    expectedType,
    expectedValueType,
    expression: offsetExpression(literal, expressionOffset),
    resolveMember: member => {
      // A coordinate occupies one typed point slot, but has no declaration.
      // Preserve its cardinality without erasing neighboring reference proofs.
      const coordinate = allowPointCoordinates && dslRequiredValueTypeOf(expectedType.elementType)?.kind === "point"
        ? coordinateMember(member.text) : null;
      return coordinate ? { kind: "resolved", value: { elementType: { kind: "point" }, target: geometryArrayCoordinateSource(coordinate, statementId, member.span.start)! } }
        : resolveGenericArrayMember(statementIndex, statementId, expectedType.elementType, member);
    },
    resolveArrayReference: (_sourceText, span) => ({
      kind: "invalid",
      diagnostic: { code: "array-reference-invalid", message: "array reference is not valid in a collection literal.", span }
    })
  });

  const resolveGenericArrayExpressionAt: GeometryArraySemanticAnalysis["resolveGenericArrayExpressionAt"] = ({
    statementIndex,
    statementId,
    expectedValueType,
    expectedArrayType,
    expression: sourceExpression,
    expressionOffset = 0,
    deferScalarMemberTypes
  }) => {
    const expectedType = expectedArrayType ?? dslRequiredValueTypeOf(expectedValueType);
    const expression = expressionOffset === 0 ? sourceExpression : offsetExpression(sourceExpression, expressionOffset);
    if (!expectedType || !isDslArrayValueType(expectedType) || isDslGeometryValueType(expectedType.elementType)) {
      return {
        value: null,
        valueType: null,
        diagnostics: [{
          code: "array-expression-expected-array",
          message: "collection expression には declared array type が必要です。",
          span: expression.span
        }]
      };
    }
    const enrichedExpectedType: DslArrayValueType = {
      ...expectedType,
      elementType: recordTypeWithIdentity(
        expectedType.elementType,
        recordIdentityForType(expectedType.elementType, statementIndex, input.recordSemanticAnalysis, input.resolvePath, input.resolveExternalRecordDefinition)
      )
    };
    type ValueFor = Extract<GeometryArrayExpression, { kind: "valueFor" }>;
    type MapOccurrence = { node: ValueFor; path: readonly string[] };
    const conditionalMapPaths = new Map<ValueFor, readonly string[]>();
    if (enrichedExpectedType.elementType.kind !== "record" &&
        statements[statementIndex]?.kind === "typedDeclaration") {
      const atRoot = geometryArrayModuleOwnerIndexOf(statements, statementIndex) === null;
      const collect = (candidate: GeometryArrayExpression, path: readonly string[]): MapOccurrence[] => {
        switch (candidate.kind) {
          case "valueFor":
            if (candidate.rangeSource && path.length > 0) conditionalMapPaths.set(candidate, path);
            return [{ node: candidate, path }];
          case "if": {
            const thenMaps = collect(candidate.thenBranch, [...path, "then"]);
            const elseMaps = candidate.elseBranch ? collect(candidate.elseBranch, [...path, "else"]) : [];
            if (atRoot && thenMaps.length > 0 && elseMaps.length > 0) {
              for (const occurrence of [...thenMaps, ...elseMaps]) {
                conditionalMapPaths.set(occurrence.node, occurrence.path);
              }
            }
            return [...thenMaps, ...elseMaps];
          }
          case "match":
            return candidate.arms.flatMap((arm, index) => collect(arm.expression, [...path, "arm", String(index)]));
          case "coalesce":
            return collect(candidate.right, [...path, "fallback"]);
          default: return [];
        }
      };
      collect(expression, []);
    }
    const resolveArrayReference: ResolveDslArrayExpressionInput<GenericArraySourceTarget>["resolveArrayReference"] = (sourceText, sourceSpan, localBindings) => {
        const recordCollection = recordCollectionReferenceFor(statementIndex, sourceText);
        if (recordCollection) return { kind: "resolved", ...recordCollection };
        const authored = authoredWholeCollectionSource(statementIndex, sourceText);
        if (authored) {
          if (authored.deferredValueId) return { kind: "deferred", targetValueId: authored.deferredValueId };
          const selected = authored.selected;
          const target = selected ? genericValuesByStatementIndex.get(selected.exported) : undefined;
          return target && selected ? { kind: "resolved", targetValueId: selected.valueId, valueType: target.declaredValueType }
            : { kind: "invalid", diagnostic: { code: "array-reference-not-array", message: `公開 collection「${sourceText}」を解決できません。`, span: sourceSpan } };
        }
        const path = referencePath(sourceText);
        if (!path || path.segments.length === 0) return { kind: "invalid", diagnostic: { code: "array-invalid-reference", message: "array alias の参照が不正です。", span: sourceSpan } };
        const lookup = input.resolvePath(statementIndex, path);
        if (path.segments.length === 1 && !path.absolute) {
          const localBinding = [...(localBindings ?? [])].reverse().find((candidate) => candidate.name === path.segments[0]);
          if (localBinding) {
            return localBinding.collectionValueType
              ? { kind: "resolved", targetValueId: localBinding.bindingId, valueType: localBinding.collectionValueType }
              : { kind: "invalid", diagnostic: { code: "array-reference-not-array", message: `参照先「${sourceText}」は collection binder ではありません。`, span: sourceSpan } };
          }
          const parameter = moduleParameterByName(statements, stableStatementIdByIndex, statementIndex, path.segments[0]!);
          const parameterType = parameter
            ? genericModuleParametersBySlot.get(`${parameter.definitionStatementId}:${parameter.parameterIndex}`)?.valueType ?? null
            : null;
          const shadowedByLocal = parameter && lookup.kind === "resolved" &&
            geometryArrayModuleOwnerIndexOf(statements, lookup.declaration.statementIndex) === parameter.definitionStatementIndex;
          if (parameter && parameterType && !shadowedByLocal) {
            const valueType = isDslOptionalValueType(parameter.parameter.valueType)
              ? { kind: "optional" as const, valueType: parameterType }
              : parameterType;
            return { kind: "resolved", targetValueId: `${parameter.definitionStatementId}:parameter:${parameter.parameterIndex}`, valueType };
          }
        }
        if (!input.stagedAuthoredEndpoint && lookup.kind === "invalidTraversal" && lookup.declaration.kind === "moduleInstance" && path.segments.length === 2 && lookup.segmentIndex === 1) {
          const instance = lookup.declaration.statement.kind === "moduleInstance" ? lookup.declaration.statement : null;
          if (!instance) return { kind: "deferred", targetValueId: geometryArrayDeferredModuleExportId(lookup.declaration.statementId, path.segments[1]!) };
          const definitionLookup = input.resolvePath(lookup.declaration.statementIndex, parseDslReferenceToken(instance.moduleName));
          if (definitionLookup.kind === "resolved" && definitionLookup.declaration.statement.kind === "moduleDefinition") {
            const exportedIndex = input.explicitModuleExport?.(definitionLookup.declaration.statementIndex, path.segments[1]!);
            const exportedType = exportedIndex != null ? genericValuesByStatementIndex.get(exportedIndex)?.valueType : null;
            if (exportedType) {
              return {
                kind: "resolved",
                targetValueId: geometryArrayDeferredModuleExportId(lookup.declaration.statementId, path.segments[1]!),
                valueType: exportedType
              };
            }
          }
          return { kind: "deferred", targetValueId: geometryArrayDeferredModuleExportId(lookup.declaration.statementId, path.segments[1]!) };
        }
        if (lookup.kind !== "resolved") {
          const message = lookup.kind === "forward"
            ? `array「${sourceText}」はこの位置より後で宣言されています。`
            : lookup.kind === "ambiguous"
              ? `array 参照が曖昧です: ${sourceText}`
              : `未解決の array 参照です: ${sourceText}`;
          return {
            kind: "invalid",
            diagnostic: {
              code: `array-reference-${lookup.kind}`,
              message,
              span: sourceSpan,
              presentation: { key: `diagnostic.array-reference-${lookup.kind}`, parameters: { reference: sourceText } }
            }
          };
        }
        if (lookup.declaration.kind === "carry" && lookup.declaration.statement.kind === "element") {
          const carry = lookup.declaration.statement.forCarries?.find((candidate) => candidate.name === lookup.declaration.name);
          if (carry && isDslArrayValueType(carry.valueType)) {
            return {
              kind: "resolved",
              targetValueId: immutableCarryCollectionValueId(
                bindingIdForStableStatementId(lookup.declaration.statementId)
              ),
              valueType: {
                ...carry.valueType,
                elementType: recordTypeWithIdentity(carry.valueType.elementType, recordIdentityForType(
                  carry.valueType.elementType, lookup.declaration.statementIndex,
                  input.recordSemanticAnalysis, input.resolvePath, input.resolveExternalRecordDefinition
                ))
              }
            };
          }
        }
        const target = genericValuesByStatementIndex.get(lookup.declaration.statementIndex);
        if (!target) {
          return {
            kind: "invalid",
            diagnostic: {
              code: "array-reference-not-array",
              message: `参照先「${sourceText}」はこの collection 型と互換性のある array ではありません。`,
              span: sourceSpan,
              presentation: { key: "diagnostic.array-reference-not-array", parameters: { reference: sourceText } }
            }
          };
        }
        return { kind: "resolved", targetValueId: target.statementId, valueType: target.declaredValueType };
      };
    return resolveDslArrayExpression<GenericArraySourceTarget>({
      bindingOwnerId: statementId,
      expectedType: enrichedExpectedType,
      expectedValueType: isDslOptionalValueType(expectedValueType)
        ? { kind: "optional", valueType: enrichedExpectedType } : enrichedExpectedType,
      expression,
      resolveMember: (member, localBindings) => {
        const ordinary=resolveGenericArrayMember(statementIndex, statementId, enrichedExpectedType.elementType, member, localBindings);
        if(ordinary.kind==="resolved")return ordinary;
        if(deferScalarMemberTypes&&scalarTypeOfDslValueType(enrichedExpectedType.elementType)){
          const parsed=parseScalarExpression(member.text,{start:0,end:member.text.length},{rolePostfix:input.stagedAuthoredEndpoint});
          if(parsed.ast&&!parsed.diagnostics.length)return {kind:"resolved",value:{elementType:enrichedExpectedType.elementType,target:{kind:"scalarExpression",statementId,statementIndex}}};
        }
        return ordinary;
      },
      resolveOptionalCollectionMatchScrutinee: (sourceText, _sourceSpan, localBindings) => {
        const path = referencePath(sourceText);
        if (!path || path.segments.length === 0) return null;
        if (path.segments.length === 1 && !path.absolute) {
          if (localBindings?.some((binding) => binding.name === path.segments[0])) return null;
          const parameter = moduleParameterByName(statements, stableStatementIdByIndex, statementIndex, path.segments[0]!);
          if (parameter && isDslOptionalValueType(parameter.parameter.valueType)) {
            const required = dslRequiredValueTypeOf(parameter.parameter.valueType);
            return required && isDslArrayValueType(required) ? required : null;
          }
        }
        const lookup = input.resolvePath(statementIndex, path);
        if (lookup.kind === "resolved") {
          const target = genericValuesByStatementIndex.get(lookup.declaration.statementIndex);
          return target && isDslOptionalValueType(target.declaredValueType) ? target.valueType : null;
        }
        if (lookup.kind === "invalidTraversal" && lookup.declaration.kind === "moduleInstance" && path.segments.length === 2 && lookup.segmentIndex === 1) {
          const instance = lookup.declaration.statement.kind === "moduleInstance" ? lookup.declaration.statement : null;
          if (!instance) return null;
          const definitionLookup = input.resolvePath(lookup.declaration.statementIndex, parseDslReferenceToken(instance.moduleName));
          if (definitionLookup.kind !== "resolved" || definitionLookup.declaration.statement.kind !== "moduleDefinition") return null;
          const exportedIndex = input.explicitModuleExport?.(definitionLookup.declaration.statementIndex, path.segments[1]!);
          const target = exportedIndex != null ? genericValuesByStatementIndex.get(exportedIndex) : null;
          return target && isDslOptionalValueType(target.declaredValueType) ? target.valueType : null;
        }
        return null;
      },
      resolveArrayReference,
      resolveValueFor: (valueFor, localBindings) => {
        const binderId = conditionalMapPaths.has(valueFor)
          ? `value-for-binder:branch:${encodeIdentityTuple([statementId, ...conditionalMapPaths.get(valueFor)!])}`
          : `value-for-binder:${statementId}`;
        if (valueFor.rangeSource) {
          const resultElementType = scalarTypeOfDslValueType(enrichedExpectedType.elementType);
          if (!resultElementType) return {
            kind: "invalid",
            diagnostic: { code: "array-value-for-source-unsupported",
              message: "range を使う value-for の scalar result には scalar または choice 型が必要です。", span: valueFor.span }
          };
          return { kind: "resolved", value: {
            kind: "map", valueType: enrichedExpectedType, sourceValueId: valueForRangeSourceId(binderId),
            rangeSource: valueFor.rangeSource, sourceElementType: { kind: "number" }, resultElementType,
            binderId, binder: valueFor.binder, binderSpan: valueFor.binderSpan,
            sourceSpan: valueFor.sourceSpan, bodySpan: valueFor.bodySpan, sourceOrder: statementIndex
          }};
        }
        // The same dot can name a nominal Record field or a public Module
        // slot. Use the exact Record proof before probing the instance path.
        const recordSource = input.stagedAuthoredEndpoint
          ? recordCollectionReferenceFor(statementIndex, valueFor.sourceText)
          : null;
        const authored = recordSource ? null : authoredWholeCollectionSource(statementIndex, valueFor.sourceText);
        const parsedSource = parseDslSourceReference(valueFor.sourceText);
        const sourcePath = authored?.reference.path ?? (parsedSource.kind === "valid" ? parsedSource.reference.path : null);
        if (!sourcePath || sourcePath.segments.length === 0) {
          return { kind: "invalid", diagnostic: { code: "array-value-for-source-invalid", message: "value-for の source には whole-value collection reference が必要です。", span: valueFor.sourceSpan } };
        }
        let sourceValueId = authored?.selected?.valueId ?? null;
        let sourceValueType = authored?.selected ? genericValuesByStatementIndex.get(authored.selected.exported)?.valueType ?? null : null;
        // A match arm's binder shadows the enclosing declaration, even if
        // its value is not a collection. Reuse the typed reference resolver.
        if (!sourcePath.absolute && sourcePath.segments.length === 1 &&
            localBindings?.some(binding => binding.name === sourcePath.segments[0])) {
          const resolved = resolveArrayReference(valueFor.sourceText, valueFor.sourceSpan, localBindings);
          if (resolved.kind !== "resolved" || !isDslArrayValueType(resolved.valueType)) {
            return { kind: "invalid", diagnostic: resolved.kind === "invalid" ? resolved.diagnostic : {
              code: "array-value-for-source-invalid", message: "value-for source には collection binder が必要です。", span: valueFor.sourceSpan
            } };
          }
          sourceValueId = resolved.targetValueId;
          sourceValueType = resolved.valueType;
        }
        if (recordSource && isDslArrayValueType(recordSource.valueType)) {
          sourceValueType = recordSource.valueType;
          sourceValueId = recordSource.targetValueId;
        }
        if (!sourceValueType && !authored && sourcePath.segments.length === 1 && !sourcePath.absolute) {
          const parameter = moduleParameterByName(statements, stableStatementIdByIndex, statementIndex, sourcePath.segments[0]!);
          if (parameter) {
            sourceValueType = genericModuleParametersBySlot.get(`${parameter.definitionStatementId}:${parameter.parameterIndex}`)?.valueType ?? null;
            sourceValueId = sourceValueType ? `${parameter.definitionStatementId}:parameter:${parameter.parameterIndex}` : null;
          }
        }
        if (!recordSource && !authored && parsedSource.kind === "valid" && parsedSource.reference.property) {
          const resolved = resolveArrayReference(valueFor.sourceText, valueFor.sourceSpan);
          if (resolved.kind === "resolved" && isDslArrayValueType(resolved.valueType)) {
            sourceValueType = resolved.valueType;
            sourceValueId = resolved.targetValueId;
          }
        }
        const lookup = sourceValueType || authored ? null : input.resolvePath(statementIndex, sourcePath);
        if (!input.stagedAuthoredEndpoint && !sourceValueType && lookup?.kind === "invalidTraversal" && lookup.declaration.kind === "moduleInstance" && sourcePath.segments.length === 2 && lookup.segmentIndex === 1) {
          const definitionLookup = input.resolvePath(lookup.declaration.statementIndex, parseDslReferenceToken(lookup.declaration.statement.kind === "moduleInstance" ? lookup.declaration.statement.moduleName : ""));
          if (definitionLookup.kind === "resolved" && definitionLookup.declaration.statement.kind === "moduleDefinition") {
            const exportedIndex = input.explicitModuleExport?.(definitionLookup.declaration.statementIndex, sourcePath.segments[1]!);
            sourceValueType = exportedIndex != null ? genericValuesByStatementIndex.get(exportedIndex)?.valueType ?? null : null;
            sourceValueId = geometryArrayDeferredModuleExportId(lookup.declaration.statementId, sourcePath.segments[1]!);
          }
        }
        if (!sourceValueType && lookup?.kind === "resolved") {
          if (lookup.declaration.kind === "carry" && lookup.declaration.statement.kind === "element") {
            const carry = lookup.declaration.statement.forCarries?.find((candidate) => candidate.name === lookup.declaration.name);
            if (carry && isDslArrayValueType(carry.valueType)) {
              const elementTypeIdentity = carry.valueType.elementType.kind === "record"
                ? recordIdentityForType(
                    carry.valueType.elementType,
                    lookup.declaration.statementIndex,
                    input.recordSemanticAnalysis,
                    input.resolvePath, input.resolveExternalRecordDefinition
                  ) ?? carry.valueType.elementType.identity ?? null
                : null;
              sourceValueType = {
                ...carry.valueType,
                elementType: recordTypeWithIdentity(carry.valueType.elementType, elementTypeIdentity)
              };
              sourceValueId = immutableCarryCollectionValueId(
                bindingIdForStableStatementId(lookup.declaration.statementId)
              );
            }
          } else {
            const target = genericValuesByStatementIndex.get(lookup.declaration.statementIndex);
            sourceValueType = target?.valueType ?? null;
            sourceValueId = target?.statementId ?? null;
          }
        }
        if (!sourceValueType || !sourceValueId) {
          const code = lookup?.kind === "forward" ? "array-value-for-source-forward" : "array-value-for-source-invalid";
          return { kind: "invalid", diagnostic: { code, message: `value-for source「${valueFor.sourceText}」は解決できない collection です。`, span: valueFor.sourceSpan } };
        }
        const sourceElementType = scalarTypeOfDslValueType(sourceValueType.elementType)
          ?? recordTypeReferenceOfDslValueType(sourceValueType.elementType);
        const resultElementType = scalarTypeOfDslValueType(enrichedExpectedType.elementType)
          ?? recordTypeReferenceOfDslValueType(enrichedExpectedType.elementType);
        if (!sourceElementType || !resultElementType) {
          return { kind: "invalid", diagnostic: { code: "array-value-for-source-unsupported", message: "この value-for の source/result は scalar、choice、または nominal-record collection である必要があります。", span: valueFor.span } };
        }
        if ((sourceElementType.kind === "record") !== (resultElementType.kind === "record")) {
          return { kind: "invalid", diagnostic: { code: "array-value-for-source-unsupported", message: "nominal-record value-for は nominal-record collection 同士でのみ使用できます。", span: valueFor.span } };
        }
        const mapped: DslArrayMappedValue = {
          kind: "map",
          valueType: enrichedExpectedType,
          sourceValueId,
          sourceElementType,
          resultElementType,
          binderId,
          binder: valueFor.binder,
          binderSpan: valueFor.binderSpan,
          sourceSpan: valueFor.sourceSpan,
          bodySpan: valueFor.bodySpan,
          sourceOrder: statementIndex
        };
        return { kind: "resolved", value: mapped };
      }
    });
  };

  for (const semantic of genericValues) {
    const statement = statements[semantic.statementIndex];
    if (!statement || statement.kind !== "typedDeclaration") continue;
    const initializerSpan = statement.payloadSpans.initializer;
    if (!initializerSpan) continue;
    const parsed = parseGeometryArrayExpression(statement.initializer, undefined, input.stagedAuthoredEndpoint);
    for (const issue of parsed.diagnostics) {
      const span = { start: issue.span.start + initializerSpan.start, end: issue.span.end + initializerSpan.start };
      diagnostics.push(diagnostic(statement, span, issue.code.replace(/^geometry-array/, "array"), issue.message));
    }
    if (!parsed.expression || parsed.diagnostics.length > 0) continue;
    const resolved = resolveGenericArrayExpressionAt({
      statementIndex: semantic.statementIndex,
      statementId: semantic.statementId,
      expectedValueType: semantic.declaredValueType,
      expectedArrayType: semantic.valueType,
      expression: parsed.expression,
      expressionOffset: initializerSpan.start
    });
    for (const issue of resolved.diagnostics) diagnostics.push(diagnostic(statement, issue.span, issue.code, issue.message, issue.presentation));
    semantic.value = resolved.value;
  }

  // Module array arguments use the shared collection resolver. The Module
  // semantic pass owns binding; this pass retains resolved literal members
  // and checks existing whole-value aliases at the call site.
  for (const [statementIndex, statement] of statements.entries()) {
    if (statement.kind !== "moduleInstance") continue;
    const calleeLookup = input.resolvePath(statementIndex, parseDslReferenceToken(statement.moduleName));
    if (calleeLookup.kind !== "resolved" || calleeLookup.declaration.statement.kind !== "moduleDefinition") continue;
    const parameters = calleeLookup.declaration.statement.parameters;
    const positional = statement.arguments.filter((argument) => argument.label === null);
    let positionalIndex = 0;
    for (const [parameterIndex, parameter] of parameters.entries()) {
      const argument = statement.arguments.find((candidate) => candidate.label === parameter.name) ?? positional[positionalIndex++];
      if (!argument || argument.value.trim() === "none") continue;
      if (geometryArrayTypeOfModuleParameter(parameter)) {
        // This is not the generic array literal path below. Check authored
        // indexes before materialization, including in uninstantiated callers.
        if (input.stagedAuthoredEndpoint) {
          const parsed = parseGeometryArrayExpression(argument.value, undefined, true);
          if (parsed.expression?.kind === "literal") for (const member of parsed.expression.members) {
            const reference = parseDslAuthoredGeometryOperandReference(member.text) ?? parsedSourceReference(member.text);
            const issue = reference && inlineGeometryArrayMemberIndexDiagnostic(
              reference, argument.valueSpan.start + member.span.start
            );
            if (issue) diagnostics.push(diagnostic(statement, issue.span, issue.code, issue.message));
          }
        }
        continue;
      }
      if (!arrayValueTypeOfParameter(parameter)) continue;
      const reference = referencePath(argument.value);
      if (!reference) {
        const parsed = parseGeometryArrayExpression(argument.value, undefined, input.stagedAuthoredEndpoint);
        const expectedType = genericModuleParametersBySlot.get(`${calleeLookup.declaration.statementId}:${parameterIndex}`)?.valueType
          ?? arrayValueTypeOfParameter(parameter);
        if (parsed.expression?.kind !== "literal" || parsed.diagnostics.length > 0 || !expectedType) {
          diagnostics.push(diagnostic(
            statement,
            argument.valueSpan,
            "array-argument-invalid",
            `array parameter「${parameter.name}」には compatible な collection value が必要です。`,
            { key: "diagnostic.array-argument-invalid", parameters: { parameter: parameter.name } }
          ));
          continue;
        }
        const resolved = resolveTypedArrayLiteralAt({
          statementIndex,
          statementId: statementIdAt(stableStatementIdByIndex, statementIndex, "module instance"),
          expectedType,
          expectedValueType: parameter.valueType ?? expectedType,
          literal: parsed.expression,
          expressionOffset: argument.valueSpan.start
        });
        for (const issue of resolved.diagnostics) {
          diagnostics.push(diagnostic(statement, issue.span, issue.code, issue.message, issue.presentation));
        }
        if (resolved.value?.kind === "literal") {
          let byArgument = moduleArgumentCollectionLiteralsByStatementIndex.get(statementIndex);
          if (!byArgument) {
            byArgument = new Map();
            moduleArgumentCollectionLiteralsByStatementIndex.set(statementIndex, byArgument);
          }
          byArgument.set(statement.arguments.indexOf(argument), resolved.value);
        }
        continue;
      }
      const lookup = input.resolvePath(statementIndex, reference);
      if (lookup.kind !== "resolved") continue;
      const actual = genericValuesByStatementIndex.get(lookup.declaration.statementIndex)?.valueType;
      const expected = genericModuleParametersBySlot.get(`${calleeLookup.declaration.statementId}:${parameterIndex}`)?.valueType
        ?? arrayValueTypeOfParameter(parameter);
      if (!actual || !expected || !isDslNonArrayValueTypeAssignable(actual.elementType, expected.elementType)) {
        diagnostics.push(diagnostic(
          statement,
          argument.valueSpan,
          "array-argument-type-mismatch",
          `array argument「${argument.value}」の型が parameter「${parameter.name}」と一致しません。`,
          { key: "diagnostic.array-argument-type-mismatch", parameters: { argument: argument.value, parameter: parameter.name } }
        ));
      }
    }
  }

  return {
    values,
    valuesByStatementId,
    valuesByStatementIndex,
    moduleParameters,
    moduleParametersBySlot,
    genericValues,
    genericValuesByStatementId,
    genericValuesByStatementIndex,
    genericModuleParameters,
    genericModuleParametersBySlot,
    resolveGeometryArrayExpressionAt,
    resolveGenericArrayExpressionAt,
    resolveTypedArrayLiteralAt,
    moduleArgumentCollectionLiteralsByStatementIndex,
    ...(input.stagedAuthoredEndpoint ? { stagedAuthoredEndpoint: true as const } : {}),
    ...(input.resolveGeometryStageSelection
      ? { resolveGeometryStageSelection: input.resolveGeometryStageSelection }
      : {}),
    diagnostics
  };
};
