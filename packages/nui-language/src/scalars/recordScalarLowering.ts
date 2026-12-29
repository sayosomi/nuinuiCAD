import { containsCallLocalArgument, parseCallLocalArgumentExpression } from "./callLocalArgumentReferences";
import { isRootNumericConstructionInputBinding } from "../dsl/rootNumericConstructionInputs";
import type { ModuleRecordValueExpressionSemantic, ModuleScalarExpressionSemantic, ModuleRecordFieldSourceTarget, ModuleGeometryPropertyReference } from "../dsl/moduleSemanticTypes";
import { encodeIdentityTuple } from "../document/identityTuple";
import { parseDslReferenceToken } from "../dsl/dslReferenceTokens";
import type {
  RecordDefinitionSemantic,
  RecordComputedFieldSemantic,
  RecordFieldSemantic,
  RecordConstructorFieldSemantic,
  RecordFieldIdentity,
  RecordSemanticAnalysis,
  RecordTypeIdentity,
  RecordValueExpressionSemantic,
  RecordValueIdentity,
  RecordValueSemantic
} from "../dsl/recordSemanticAnalysis";
import {
  resolveSourceLexicalPath,
  type SourceLexicalNamespaceIndex
} from "../dsl/sourceLexicalNamespaceIndex";
import { inlineRecordCollectionMemberId, parseRecordConstructorFields, readableRecordFields, resolveRecordMember, requiredRecordNoneIssue, requiredRecordReferenceNeedsResolution } from "../dsl/recordSemanticAnalysis";
import type { DslDiagnosticPresentation, DslSpan } from "../dsl/dslTypes";
import type {
  BindingCatalog,
  BindingId,
  BindingSeed,
  SourceNamespaceBindingLookup,
  SourceNamespaceBindingResolver
} from "./bindingCatalog";
import type { BindingResolution } from "./bindingResolution";
import { projectAuthoredCollectionIndex, projectAuthoredPublicCollectionIndex, projectAuthoredLoopMember, projectAuthoredConstructionInput, projectAuthoredOrdinaryMember, type ScalarExpressionAst, type ScalarValueMatchArmNode } from "./expressionAst";
import { parseScalarExpression } from "./expressionParser";
import type { ScalarExpressionResolvedReference } from "./typedExpressionAst";
import { scalarTypesEqual, type ScalarExpressionType } from "./types";
import { dslRequiredValueTypeOf, isDslOptionalValueType, isDslRecordValueType, scalarExpressionTypeOfDslValueType } from "../dsl/dslValueTypes";

/** The ordered source witness for a nominal Record literal is shared by
 * root and Module loops. Explicit none is not an unresolved Record and a
 * named Record retains its own declaration rather than a synthetic slot. */
export type RecordIterationLiteralMember =
  | { kind: "none"; ordinal: number; statementId: string }
  | { kind: "record"; ordinal: number; value: RecordValueSemantic; inline: boolean };

export const recordIterationLiteralMembers = (
  sourceStatementId: string,
  literal: Extract<NonNullable<import("../dsl/geometryArraySemanticAnalysis").GenericArrayValueSemantic["value"]>, { kind: "literal" }>,
  analysis: RecordSemanticAnalysis | null | undefined,
  typeIdentity: RecordTypeIdentity,
  optional: boolean,
  literalOrdinal = 0
): readonly RecordIterationLiteralMember[] | null => {
  const members: RecordIterationLiteralMember[] = [];
  for (const [ordinal, member] of literal.members.entries()) {
    const slot = inlineRecordCollectionMemberId(sourceStatementId, literalOrdinal, ordinal);
    if (optional && member.target.kind === "scalarValue" &&
        parseScalarExpression(member.sourceText, { start: 0, end: member.sourceText.length }).ast?.kind === "noneLiteral") {
      members.push({ kind: "none", ordinal, statementId: slot });
      continue;
    }
    if (member.target.kind !== "recordValue") return null;
    const value = analysis?.valuesByStatementId.get(member.target.statementId);
    if (!value || value.typeIdentity !== typeIdentity) return null;
    const inline = value.inlineCollectionMember?.collectionStatementId === sourceStatementId;
    if (inline && (value.statementId !== slot || value.inlineCollectionMember?.literalOrdinal !== literalOrdinal)) return null;
    members.push({ kind: "record", ordinal, value, inline });
  }
  return members;
};

export type RecordScalarFieldInitializer = {
  bindingId: BindingId;
  recordValueStatementId: RecordValueIdentity;
  field: RecordFieldIdentity;
  fieldPath?: readonly RecordFieldIdentity[];
  fieldName: string;
  statementIndex: number;
  sourceOrder: number;
  raw: string;
  span: DslSpan;
  sourceStatementIndex?: number;
  computedReceiver?: RecordComputedReceiver;
  computedSource?: import("../dsl/dslTypes").DslStatement;
  expectedType: ScalarExpressionType;
  /** Explicit caller-authored constructor argument, not a default or synthesized projection. */
  authoredFieldArgument?: true;
  /** A local default retains its definition as the lexical Source owner. */
  authoredFieldDefault?: true;
  /** Projected scalar AST for a record-valued control-flow initializer. */
  ast?: ScalarExpressionAst;
  /** Compiler-only metadata for suppressing repeated diagnostics from the
   * shared authored record control-flow shell. */
  recordControlFlowProjection?: RecordScalarControlFlowProjection;
};

export type RecordComputedReceiver = {
  definition: RecordDefinitionSemantic;
  valueStatementId: RecordValueIdentity;
  fieldPrefix: readonly RecordFieldIdentity[];
  validationOnly?: boolean;
};

export type RecordScalarControlFlowShell =
  | {
      kind: "if";
      span: DslSpan;
      conditionSpan: DslSpan;
    }
  | {
      kind: "match";
      span: DslSpan;
      scrutineeSpan: DslSpan;
      caseLabelSpans: readonly DslSpan[];
    };

export type RecordScalarControlFlowProjection = {
  recordValueStatementId: RecordValueIdentity;
  diagnosticOwner: boolean;
  shells: readonly RecordScalarControlFlowShell[];
};

export const recordDefaultKeyFor = (recordStatementId: RecordTypeIdentity, fieldIndex: number): BindingId =>
  `record-default:${JSON.stringify([recordStatementId, fieldIndex])}` as BindingId;

export const recordComputedReceiverKeyFor = (recordStatementId: RecordTypeIdentity): RecordValueIdentity =>
  `record-computed-receiver:${JSON.stringify(recordStatementId)}`;

export type ForeignRecordDefaultSlot = {
  bindingId: BindingId;
  defaultKey: BindingId;
  statementIndex: number;
  /** When instantiating a computed template, map its symbolic self slots to the consumer's actual bindings. */
  receiverBindings?: ReadonlyMap<BindingId, BindingId>;
};

export type DeferredRecordFieldProjection = {
  /** A selected nested constructor operand needs the resolved Record runtime,
   * just like a definition-owned default; do not reparse its index as a scalar. */
  selectedOperand?:true;
  bindingId: BindingId;
  recordValueStatementId: RecordValueIdentity;
  fieldName: string;
  fieldPath: readonly RecordFieldIdentity[];
  type: ScalarExpressionType;
  statementIndex: number;
};

const recordFieldUsesLocalArgument = (field: RecordConstructorFieldSemantic): boolean =>
  !field.defaultOrigin && field.value.includes(".") &&
  containsCallLocalArgument(parseCallLocalArgumentExpression(field.value));

const recordValueNeedsSemanticProjection = (value: RecordValueExpressionSemantic | null): boolean => {
  if (!value) return false;
  // An authored public member needs the resolved collection identity, not a synthetic scalar name.
  if (value.kind === "collectionIndex") return value.expression.authoredMember !== undefined;
  if(value.kind==="reference"&&value.reference.deferredLoopMember)return true;
  if (value.kind === "constructor") return value.constructor.fields.some(field => field.defaultOrigin !== undefined || recordFieldUsesLocalArgument(field));
  if (value.kind === "if") return recordValueNeedsSemanticProjection(value.thenBranch) || recordValueNeedsSemanticProjection(value.elseBranch);
  if (value.kind === "match") return value.arms.some(arm => recordValueNeedsSemanticProjection(arm.expression));
  if (value.kind === "coalesce") return recordValueNeedsSemanticProjection(value.left) || recordValueNeedsSemanticProjection(value.right);
  return false;
};

export type RecordScalarLoweringPlan = {
  /** Constructor-owned field slots only. Alias values intentionally add no storage. */
  bindingSeeds: readonly BindingSeed[];
  /** Exact authored constructor field expressions, in record declaration order. */
  initializers: readonly RecordScalarFieldInitializer[];
  foreignDefaultSlots: readonly ForeignRecordDefaultSlot[];
  deferredFieldProjections: readonly DeferredRecordFieldProjection[];
  /** Every lowerable record value, including aliases, mapped to its backing scalar slots. */
  fieldBindingIdsByValueStatementId: ReadonlyMap<RecordValueIdentity, ReadonlyMap<number, BindingId>>;
  /** Scalar backing for nested record member paths. */
  fieldBindingIdsByAccessPathByValueStatementId: ReadonlyMap<RecordValueIdentity, ReadonlyMap<string, BindingId>>;
  /** Values that are semantically present but cannot be lowered by this leaf. */
  unresolvedValueStatementIds: readonly RecordValueIdentity[];
};

/** Exact field backing already proved by the Record scalar planner, including
 * its identity-proven external aliases. No receiver spelling or consumer scope
 * participates in this lookup. */
export type RecordScalarFieldBindings = Pick<RecordScalarLoweringPlan,
  "fieldBindingIdsByValueStatementId" | "fieldBindingIdsByAccessPathByValueStatementId">;

export const recordScalarFieldBindingIdFor = (
  bindings: RecordScalarFieldBindings | undefined,
  valueStatementId: RecordValueIdentity,
  fieldPath: readonly RecordFieldIdentity[]
): BindingId | undefined => bindings?.fieldBindingIdsByAccessPathByValueStatementId.get(valueStatementId)?.get(recordFieldPathKey(fieldPath))
  ?? (fieldPath.length === 1 ? bindings?.fieldBindingIdsByValueStatementId.get(valueStatementId)?.get(fieldPath[0]!.fieldIndex) : undefined);

/** Compiler-owned scalar backing for a whole-record alias resolved outside the
 * source-only record namespace. The caller proves the nominal type and
 * supplies existing field bindings; this planner never creates storage for it. */
export type ExternalRecordScalarAlias = {
  typeIdentity: RecordTypeIdentity;
  fieldBindingIdsByFieldIndex: ReadonlyMap<number, BindingId>;
};

export type RecordScalarPropertyIssue = {
  code:
    | "construction-input-unknown"
    | "construction-input-unsupported"
    | "construction-input-omitted"
    | "record-computed-invalid-self-member"
    | "record-field-unknown"
    | "record-field-unavailable"
    | "record-value-forward-reference"
    | "record-value-ambiguous"
    | "record-field-invalid-traversal"
    | "module-optional-value-required";
  span: DslSpan;
  message: string;
  presentation?: DslDiagnosticPresentation;
};

/** Source-side semantic identity retained independently of the scalar runtime slot. */
export type RecordScalarFieldAccess = {
  recordValueStatementId: RecordValueIdentity;
  field: RecordFieldIdentity;
  fieldPath?: readonly RecordFieldIdentity[];
  fieldName: string;
  bindingId: BindingId;
  span: DslSpan;
  baseSpan: DslSpan;
  propertySpan: DslSpan;
};

export type RecordScalarPropertyResolution = {
  /** Raw geometryProperty-node start -> ordinary scalar reference supplied to the shared typechecker. */
  referencesBySpanStart: ReadonlyMap<number, ScalarExpressionResolvedReference>;
  /** Resolved backing-slot dependencies in source traversal order. */
  dependencies: readonly {
    bindingId: BindingId;
    name: string;
    span: DslSpan;
    access?: RecordScalarFieldAccess;
  }[];
  accesses: readonly RecordScalarFieldAccess[];
  issues: readonly RecordScalarPropertyIssue[];
};

export type PreparedRecordScalarExpression = RecordScalarPropertyResolution & {
  ast: ScalarExpressionAst;
  /** One entry per transformed/reference AST node, in the AST's source traversal order. */
  references: readonly (BindingResolution | ScalarExpressionResolvedReference)[];
};

export type AdditionalRecordScalarPropertyResolution = {
  resolution: ScalarExpressionResolvedReference;
  /** Static collection index already resolved from a nominal-record field path. */
  collectionIndex?: number;
  dependency?: {
    bindingId: BindingId;
    name: string;
    span: DslSpan;
    access?: RecordScalarFieldAccess;
  };
  issue?: RecordScalarPropertyIssue;
};

const fieldIdentityTuple = (field: RecordFieldIdentity) => [
  field.recordStatementId,
  String(field.fieldIndex)
] as const;

export const recordScalarBindingIdFor = (
  recordValueStatementId: RecordValueIdentity,
  field: RecordFieldIdentity
): BindingId => `record-field-binding:${encodeIdentityTuple([
  recordValueStatementId,
  ...fieldIdentityTuple(field)
])}`;

export const recordScalarBindingIdForPath = (
  recordValueStatementId: RecordValueIdentity,
  path: readonly RecordFieldIdentity[]
): BindingId => path.length === 1
  ? recordScalarBindingIdFor(recordValueStatementId, path[0]!)
  : `record-field-binding-path:${encodeIdentityTuple([
      recordValueStatementId,
      ...path.flatMap((field) => [field.recordStatementId, String(field.fieldIndex)])
    ])}`;

export const isDirectIndexedRecordReadId = (valueId: string): boolean => {
  const identity = recordValueCollectionIdentityFor(valueId);
  return identity?.path.length === 2 && identity.path[0] === identity.statementId &&
    identity.path[1]!.startsWith("index:direct:");
};

/** Stable collection-runtime identity for a whole nominal record value. */
export const recordValueCollectionIdFor = (path: readonly string[], statementId: string): string =>
  `record-value:${JSON.stringify([path, statementId])}`;

/** Whole nominal records reuse the existing record-member collection runtime.
 * The JSON identity keeps the source path and statement identity unambiguous
 * while allowing semantic nodes to emit a root-form identity that this
 * compiler resolves for a concrete Module instance. */
export const recordValueCollectionIdentityFor = (valueId: string): { path: string[]; statementId: string } | null => {
  if (!valueId.startsWith("record-value:")) return null;
  try {
    const encoded = JSON.parse(valueId.slice("record-value:".length)) as unknown;
    if (!Array.isArray(encoded) || !Array.isArray(encoded[0]) || !encoded[0].every((part) => typeof part === "string") || typeof encoded[1] !== "string") return null;
    return { path: encoded[0], statementId: encoded[1] };
  } catch {
    return null;
  }
};


/** A selected record owns a singleton, distinct from its source array. */
export const indexedRecordValueCollectionIdFor = (
  collectionValueId: string, index: ScalarExpressionAst, authoredConsumer?: string
): string => recordValueCollectionIdFor([collectionValueId, authoredConsumer === undefined
  ? index.kind === "numberLiteral" ? String(index.value) : `index:${index.span.start}:${index.span.end}`
  : `index:direct:${JSON.stringify([authoredConsumer, index.span.start, index.span.end])}`
], collectionValueId);

/** Stable collection-runtime identity for a scalar field projected from a
 * whole nominal record value. */
export const recordFieldCollectionValueIdFor = (
  collectionValueId: string,
  field: Pick<RecordFieldIdentity, "recordStatementId" | "fieldIndex">,
  fieldPath: readonly RecordFieldIdentity[] = [field],
  pointKey?: "start"|"end"|"center"
) => fieldPath.length === 1
  ? `record-field-collection:${JSON.stringify([collectionValueId, field.recordStatementId, field.fieldIndex, ...(pointKey ? [pointKey] : [])])}`
  : `record-field-collection:${JSON.stringify([
      collectionValueId,
      "path",
      fieldPath.map((candidate) => [candidate.recordStatementId, candidate.fieldIndex]),
      ...(pointKey ? [pointKey] : [])
    ])}`;

/** Stable identity for the collection contents stored in a record field.
 * This is distinct from `recordFieldCollectionValueIdFor`, which identifies a
 * projection of field values across a record collection. */
export const recordFieldContentsCollectionValueIdFor = (
  recordCollectionValueId: string,
  fieldPath: readonly RecordFieldIdentity[]
): string => `record-field-contents:${JSON.stringify([
  recordCollectionValueId,
  fieldPath.map((field) => [field.recordStatementId, field.fieldIndex])
])}`;

export const mappedRecordMemberValueIdFor = (collectionValueId: string, index: number): string =>
  recordValueCollectionIdFor([collectionValueId, String(index)], collectionValueId);
export const indexedRecordFieldContentsCollectionValueIdFor = (
  collectionValueId: string,
  index: number,
  fieldPath: readonly RecordFieldIdentity[]
) => recordFieldContentsCollectionValueIdFor(
  mappedRecordMemberValueIdFor(collectionValueId, index),
  fieldPath
);
export const recordFieldContentsIdForOrdinal = (
  record: {collectionValueId:string;members?:readonly ({statementId:string}|null)[] | null},
  index: number,
  fieldPath: readonly RecordFieldIdentity[],
  scopedValueId: (valueId: string) => string
): string => {
  const listedRecord = record.members?.[index];
  return listedRecord
    ? recordFieldContentsCollectionValueIdFor(scopedValueId(recordValueCollectionIdFor([], listedRecord.statementId)), fieldPath)
    : indexedRecordFieldContentsCollectionValueIdFor(scopedValueId(record.collectionValueId), index, fieldPath);
};

export const recordFieldContentsCollectionIdentityFor = (valueId: string): { recordCollectionValueId: string; fieldPath: RecordFieldIdentity[] } | null => {
  if (!valueId.startsWith("record-field-contents:")) return null;
  try {
    const tuple = JSON.parse(valueId.slice("record-field-contents:".length)) as unknown;
    if (!Array.isArray(tuple) || tuple.length !== 2 || typeof tuple[0] !== "string" || !Array.isArray(tuple[1])) return null;
    const fieldPath = tuple[1].flatMap((field): RecordFieldIdentity[] => Array.isArray(field) && field.length === 2 && typeof field[0] === "string" && Number.isInteger(field[1]) && field[1] >= 0
      ? [{ recordStatementId: field[0], fieldIndex: field[1] }] : []);
    return fieldPath.length > 0 && fieldPath.length === tuple[1].length ? { recordCollectionValueId: tuple[0], fieldPath } : null;
  } catch { return null; }
};

export const recordFieldPathKey = (path: readonly RecordFieldIdentity[]) => JSON.stringify(
  path.map((field) => [field.recordStatementId, field.fieldIndex])
);

type ScalarRecordMemberResolution =
  | { kind: "resolved"; field: RecordFieldIdentity; fieldName: string; fieldPath: readonly RecordFieldIdentity[]; type: ScalarExpressionType }
  | { kind: "unknown" }
  | { kind: "invalidTraversal" }
  | { kind: "nonScalar" };

const scalarRecordMemberFor = (
  analysis: RecordSemanticAnalysis,
  typeIdentity: RecordTypeIdentity,
  property: string
): ScalarRecordMemberResolution => {
  const parts = property.split(".").map((part) => /^([A-Za-z_][A-Za-z0-9_]*)(?:\[(\d+)\])?$/.exec(part));
  if (!parts.length || parts.some((part) => !part)) return { kind: "unknown" };
  let type: import("../dsl/dslValueTypes").DslValueType = { kind: "record", name: "", identity: typeIdentity };
  const fieldPath: RecordFieldIdentity[] = [];
  let field: RecordFieldSemantic | null = null;
  for (const part of parts) {
    if (type.kind === "record") {
      const definition: RecordDefinitionSemantic | null = analysis.definitionsByStatementId.get(type.identity ?? "") ?? null;
      field = definition ? readableRecordFields(definition).find(candidate => candidate.name === part![1]) ?? null : null;
      if (!field) return { kind: "unknown" };
      fieldPath.push(field.identity);
      type = field.type;
      if (part![2] !== undefined) {
        if (type.kind !== "array") return { kind: "unknown" };
        type = type.elementType;
      }
      continue;
    }
    // Geometry properties and collection length belong to their existing
    // semantic owners; the scalar record adapter must not steal them. A
    // scalar followed by another member is instead an invalid record
    // traversal and must remain owned by the record diagnostic path.
    return scalarExpressionTypeOfDslValueType(type) ? { kind: "invalidTraversal" } : { kind: "nonScalar" };
  }
  const scalar = scalarExpressionTypeOfDslValueType(type);
  return scalar && field ? { kind: "resolved", field: field.identity, fieldName: field.name, fieldPath, type: scalar } : { kind: "nonScalar" };
};

/** A field backing slot proves storage, not ordinary receiver presence.
 * Both scalar lowering entrances must use the authored declared nominal type
 * before asking for a slot. Explicit optional members have their own typed
 * semantic path and never enter this ordinary admission. */
const ordinaryScalarRecordReceiverBlock = (
  value: RecordValueSemantic
): "optionalValueRequired" | "incompatible" | null => {
  const type = value.declaredValueType;
  if (isDslOptionalValueType(type)) return "optionalValueRequired";
  return isDslRecordValueType(type) && type.identity === value.typeIdentity
    ? null : "incompatible";
};

type AuthoredRecordFieldSource = {
  readonly statementId: string;
  readonly statementIndex: number;
  readonly read: ModuleGeometryPropertyReference;
};

type AuthoredRecordFieldProof = Pick<Extract<ScalarExpressionAst, {kind: "geometryProperty"}>,
  "span" | "elementName" | "elementNameSpan" | "property" | "propertySpan"> & {
  recordFieldSource?: AuthoredRecordFieldSource;
};

/** Join an already-resolved local ordinary Source receipt to the existing
 * field backing plan. The canonical nominal identities, not source spelling,
 * select storage. The proof stays outside the typed executable expression. */
const resolveAuthoredRecordFieldBacking = ({node, proof, authority, analysis, plan}: {
  node: Extract<ScalarExpressionAst, {kind: "geometryProperty"}>;
  proof: AuthoredRecordFieldProof;
  authority?: {statementId: string; statementIndex: number; read?: ModuleGeometryPropertyReference};
  analysis: RecordSemanticAnalysis;
  plan: RecordScalarLoweringPlan;
}): AdditionalRecordScalarPropertyResolution => {
  const unavailable = (): AdditionalRecordScalarPropertyResolution => ({
    resolution: {kind:"resolvedType",bindingId:null,type:null},
    issue: {code:"record-field-unavailable",span:node.span,
      message:`record field「${node.elementName}.${node.property}」はこの実行コンテキストでは利用できません。`,
      presentation:{key:"diagnostic.record-field-unavailable",parameters:{target:`${node.elementName}.${node.property}`}}}
  });
  const same = (a:DslSpan,b:DslSpan) => a.start===b.start && a.end===b.end;
  const source=proof.recordFieldSource;
  // The current initializer's canonical per-statement read is authoritative.
  // Identical local token spans/names in sibling namespaces are not identity.
  if(!source || !authority || source.read!==authority.read ||
      source.statementId!==authority.statementId || source.statementIndex!==authority.statementIndex) return unavailable();
  const target=source.read.target;
  if(source.read.resolution!=="resolved"||!source.read.authoredOrdinaryMember||
      !same(source.read.span,node.span)||!same(source.read.elementNameSpan,node.elementNameSpan)||
      !same(source.read.propertySpan,node.propertySpan)||source.read.geometryName!==node.elementName||source.read.property!==node.property) return unavailable();
  if (!target || target.kind!=="recordField" || target.record.kind!=="recordValue" || target.record.identity || !target.type ||
      target.property || target.collectionIndex!==undefined || target.collectionFieldPath ||
      !same(proof.span,node.span) || !same(proof.elementNameSpan,node.elementNameSpan) ||
      !same(proof.propertySpan,node.propertySpan) || proof.elementName!==node.elementName || proof.property!==node.property) return unavailable();
  const owner=analysis.valuesByStatementId.get(target.record.statementId);
  if(!owner?.constructor || owner.statementIndex!==target.record.statementIndex ||
      owner.typeIdentity!==target.record.typeIdentity || owner.name!==node.elementName || ordinaryScalarRecordReceiverBlock(owner)) return unavailable();
  const path=target.fieldPath??[target.field];
  if(!path.length || path.at(-1)?.recordStatementId!==target.field.recordStatementId ||
      path.at(-1)?.fieldIndex!==target.field.fieldIndex) return unavailable();
  let nominal=owner.typeIdentity;
  let member:RecordFieldSemantic|undefined;
  const names:string[]=[];
  for(const [index,step] of path.entries()){
    if(step.recordStatementId!==nominal)return unavailable();
    const definition=analysis.definitionsByStatementId.get(step.recordStatementId);
    member=definition?.fields[step.fieldIndex];
    if(!member||member.identity.recordStatementId!==step.recordStatementId||member.identity.fieldIndex!==step.fieldIndex)return unavailable();
    names.push(member.name);
    if(index+1<path.length){
      if(member.type.kind!=="record"||!member.type.identity)return unavailable();
      nominal=member.type.identity;
    }
  }
  const type=member&&scalarExpressionTypeOfDslValueType(member.type);
  const claimed=scalarExpressionTypeOfDslValueType(target.valueType);
  if(!member||member.name!==target.fieldName||names.join(".")!==node.property||!type||type.kind==="optional"||target.type.kind==="optional"||
      !claimed||claimed.kind==="optional"||!scalarTypesEqual(type,target.type)||!scalarTypesEqual(type,claimed))return unavailable();
  const bindingId=recordScalarFieldBindingIdFor(plan,owner.statementId,path);
  if(!bindingId)return unavailable();
  const access:RecordScalarFieldAccess={recordValueStatementId:owner.statementId,field:target.field,
    ...(path.length>1?{fieldPath:path}:{}),fieldName:target.fieldName,bindingId,
    span:node.span,baseSpan:node.elementNameSpan,propertySpan:node.propertySpan};
  return {resolution:{kind:"resolvedType",bindingId,type},dependency:{bindingId,name:`${node.elementName}.${node.property}`,span:node.span,access}};
};

export const recordScalarDeclarationVersionIdFor = (
  recordValueStatementId: RecordValueIdentity,
  field: RecordFieldIdentity
) => `record-field-declaration:${encodeIdentityTuple([
  recordValueStatementId,
  ...fieldIdentityTuple(field)
])}`;

export const recordScalarDeclarationVersionIdForPath = (statementId: string, path: readonly RecordFieldIdentity[]) =>
  path.length === 1 ? recordScalarDeclarationVersionIdFor(statementId, path[0]!)
    : `record-field-declaration-path:${encodeIdentityTuple([statementId, ...path.flatMap(field => [field.recordStatementId, String(field.fieldIndex)])])}`;
const syntheticRecordField = (
  reference: { name: string; span: DslSpan },
  fieldName: string
): Extract<ScalarExpressionAst, { kind: "geometryProperty" }> => ({
  kind: "geometryProperty",
  span: reference.span,
  elementNameSpan: reference.span,
  propertySpan: reference.span,
  elementName: reference.name,
  property: fieldName
});

const recordCollectionFieldIndexNameFor = (
  baseName: string,
  fieldPath: readonly RecordFieldIdentity[]
) => {
  const field = fieldPath.at(-1);
  if (!field) throw new Error("recordScalarLowering: collection field projection requires a non-empty field path");
  return fieldPath.length === 1
    ? `__nui_record_field__${JSON.stringify([baseName, field.recordStatementId, field.fieldIndex])}`
    : `__nui_record_field__${JSON.stringify([
        baseName,
        "path",
        fieldPath.map((candidate) => [candidate.recordStatementId, candidate.fieldIndex])
      ])}`;
};

/** Retains authored optional-match binder metadata when projecting a record
 * control-flow arm into its scalar field expression. */
export const recordScalarMatchArmFor = (
  arm: Pick<ScalarValueMatchArmNode, "label" | "labelSpan" | "choiceMarker" | "binder" | "binderSpan">,
  expression: ScalarExpressionAst
): ScalarValueMatchArmNode => ({
  label: arm.label,
  labelSpan: arm.labelSpan,
  ...(arm.choiceMarker ? { choiceMarker: true } : {}),
  ...(arm.binder !== undefined ? { binder: arm.binder } : {}),
  ...(arm.binderSpan !== undefined ? { binderSpan: arm.binderSpan } : {}),
  expression
});

/** Projects one nominal-record control-flow tree into the scalar expression
 * owned by a particular field. Whole-record leaves deliberately use the
 * existing record-property adapter with the authored leaf span; the dotted
 * name exists only inside the compiler and cannot become a source occurrence. */
const projectRecordFieldExpression = (
  expression: RecordValueExpressionSemantic,
  field: { fieldIndex: number; name: string },
  fieldPath: readonly RecordFieldIdentity[]
): ScalarExpressionAst | null => {
  if (expression.kind === "constructor") {
    const constructorField = expression.constructor.fields.find((candidate) => candidate.field.fieldIndex === field.fieldIndex);
    if (!constructorField) return null;
    if (constructorField.value === "none") return { kind: "noneLiteral", span: constructorField.valueSpan };
    return parseScalarExpression(
      `${" ".repeat(constructorField.valueSpan.start)}${constructorField.value}`,
      constructorField.valueSpan
    ).ast;
  }
  if (expression.kind === "reference") return syntheticRecordField(expression.reference, field.name);
  if (expression.kind === "collectionIndex") {
    return {
      ...expression.expression,
      name: recordCollectionFieldIndexNameFor(expression.expression.name, fieldPath)
    };
  }
  if (expression.kind === "if") {
    const thenBranch = expression.thenBranch ? projectRecordFieldExpression(expression.thenBranch, field, fieldPath) : null;
    const elseBranch = expression.elseBranch ? projectRecordFieldExpression(expression.elseBranch, field, fieldPath) : null;
    return thenBranch && elseBranch
      ? {
          kind: "valueIf",
          span: expression.span,
          condition: expression.condition,
          thenBranch,
          elseBranch
        }
      : null;
  }
  if (expression.kind === "none" || expression.kind === "coalesce") return null;
  const scrutinee = expression.scrutinee;
  const arms = expression.arms.map((arm) => ({
    expression: arm.expression ? projectRecordFieldExpression(arm.expression, field, fieldPath) : null
  }));
  return arms.every((arm) => arm.expression)
    ? {
        kind: "valueMatch",
        span: expression.span,
        scrutinee,
        arms: arms.map((arm, index) => recordScalarMatchArmFor(
          expression.arms[index]!,
          arm.expression!
        ))
      }
    : null;
};

const recordControlFlowShellsFor = (
  expression: RecordValueExpressionSemantic
): readonly RecordScalarControlFlowShell[] => {
  if (expression.kind === "if") {
    return [
      { kind: "if", span: expression.span, conditionSpan: expression.condition.span },
      ...(expression.thenBranch ? recordControlFlowShellsFor(expression.thenBranch) : []),
      ...(expression.elseBranch ? recordControlFlowShellsFor(expression.elseBranch) : [])
    ];
  }
  if (expression.kind === "match") {
    return [
      {
        kind: "match",
        span: expression.span,
        scrutineeSpan: expression.scrutinee.span,
        caseLabelSpans: expression.arms.map((arm) => arm.labelSpan)
      },
      ...expression.arms.flatMap((arm) => arm.expression ? recordControlFlowShellsFor(arm.expression) : [])
    ];
  }
  return [];
};

export const scalarRecordFieldPaths = (
    analysis: RecordSemanticAnalysis | null | undefined,
    definition: RecordDefinitionSemantic,
    prefix: readonly RecordFieldIdentity[] = []
  ): { field: Extract<typeof definition.fields[number], { type: unknown }>; path: readonly RecordFieldIdentity[]; type: ScalarExpressionType }[] => readableRecordFields(definition).flatMap((field) => {
    const path = [...prefix, field.identity];
    const scalar = scalarExpressionTypeOfDslValueType(field.type);
    if (scalar) return [{ field, path, type: scalar }];
    const recordType = dslRequiredValueTypeOf(field.type);
    if (!isDslRecordValueType(recordType)) return [];
    const nested = analysis?.definitionsByStatementId.get(recordType.identity ?? "");
    return nested ? scalarRecordFieldPaths(analysis, nested, path).map(entry => ({ ...entry,
      type: isDslOptionalValueType(field.type) && entry.type.kind !== "optional"
        ? { kind: "optional" as const, valueType: entry.type } : entry.type
    })) : [];
  });

const localRecordAliasTarget = (
  analysis: RecordSemanticAnalysis,
  value: RecordValueSemantic
): RecordValueSemantic | undefined => {
  const reference = value.reference;
  if (!reference?.targetValueStatementId || !value.typeIdentity ||
      reference.targetTypeIdentity !== value.typeIdentity) return undefined;
  const target = analysis.valuesByStatementId.get(reference.targetValueStatementId);
  const sourceType = dslRequiredValueTypeOf(value.declaredValueType);
  const targetType = dslRequiredValueTypeOf(target?.declaredValueType);
  return target?.typeIdentity === value.typeIdentity &&
    isDslRecordValueType(sourceType) && sourceType.identity === value.typeIdentity &&
    isDslRecordValueType(targetType) && targetType.identity === target.typeIdentity &&
    (!isDslOptionalValueType(target.declaredValueType) || isDslOptionalValueType(value.declaredValueType))
    ? target : undefined;
};

/** Internal field view for the proven ordinary direct-number iteration route. */
export const directNumericRecordIterationValueIdFor = (sourceValueId: string): string =>
  `record-iteration-fields:${encodeIdentityTuple([sourceValueId])}`;

/** A required root literal member can borrow an already-resolved constructor's
 * direct number field slots. Only a single ordinary alias is proved here. */
export const canonicalDirectRecordArrayMember = (
  sourceNamespace: SourceLexicalNamespaceIndex,
  collection: import("../dsl/geometryArraySemanticAnalysis").GenericArrayValueSemantic,
  member: RecordValueSemantic
): RecordValueSemantic | undefined => {
  const analysis = sourceNamespace.recordSemanticAnalysis;
  const scopes = sourceNamespace.scopeIndex;
  const type = collection.declaredValueType;
  if (!analysis || collection.ownerModuleDefinitionStatementIndex !== null ||
      scopes.scopeOfStatement.get(collection.statementIndex) !== scopes.rootScopeId ||
      type.kind !== "array" || type.elementType.kind !== "record" ||
      !member.typeIdentity || type.elementType.identity !== member.typeIdentity ||
      collection.value?.kind !== "literal" || member.declaredValueType?.kind !== "record" ||
      !member.reference || member.constructor || member.inlineCollectionMember) return undefined;
  const path = parseDslReferenceToken(member.reference.name);
  if (path.absolute || path.segments.length !== 1) return undefined;
  const target = localRecordAliasTarget(analysis, member);
  return target?.constructor && target.declaredValueType?.kind === "record" &&
    !target.inlineCollectionMember && !target.reference ? target : undefined;
};

export const planRecordScalarLowering = ({
  analysis,
  sourceNamespace,
  includeValue = () => true,
  additionalRecordValueResolver
}: {
  analysis: RecordSemanticAnalysis;
  sourceNamespace: SourceLexicalNamespaceIndex;
  includeValue?: (value: RecordValueSemantic) => boolean;
  additionalRecordValueResolver?: (value: RecordValueSemantic) => ExternalRecordScalarAlias | null;
}): RecordScalarLoweringPlan => {
  const bindingSeeds: BindingSeed[] = [];
  const seedOrderByStatement = new Map<number, number>();
  const nextSeedOrder = (index: number) => { const order = seedOrderByStatement.get(index) ?? 0; seedOrderByStatement.set(index, order + 1); return order; };
  const initializers: RecordScalarFieldInitializer[] = [];
  const foreignDefaultSlots: ForeignRecordDefaultSlot[] = [];
  const deferredFieldProjections: DeferredRecordFieldProjection[] = [];
  const fieldBindingIdsByValueStatementId = new Map<RecordValueIdentity, ReadonlyMap<number, BindingId>>();
  const fieldBindingIdsByAccessPathByValueStatementId = new Map<RecordValueIdentity, ReadonlyMap<string, BindingId>>();
  const unresolvedValueStatementIds = new Set<RecordValueIdentity>();

  const mandatoryAliasTargets = new Map((analysis.recordAliasDependencies ?? [])
    .map(edge => [edge.from, edge.to]));
  const pendingAliasesByTarget = new Map<RecordValueIdentity, RecordValueIdentity[]>();
  const pendingAliasIds = new Set<RecordValueIdentity>();

  const values = [...analysis.valuesByStatementId.values()]
    .filter(includeValue)
    .sort((left, right) => left.statementIndex - right.statementIndex);



  const constructorFieldAtPath = (
    constructorFields: readonly RecordConstructorFieldSemantic[],
    path: readonly RecordFieldIdentity[],
    statementIndex: number
  ): { field: RecordConstructorFieldSemantic; path: readonly RecordFieldIdentity[]; ast?: ScalarExpressionAst; selectedOperand?:true; invalid?: true } | null => {
    let fields = constructorFields;
    let inheritedDefaultOrigin: RecordConstructorFieldSemantic["defaultOrigin"];
    let current: RecordConstructorFieldSemantic | null = null;
    for (const [index, wanted] of path.entries()) {
      current = fields.find((candidate) => candidate.field.fieldIndex === wanted.fieldIndex) ?? null;
      if (!current) return null;
      const origin = current.defaultOrigin ?? inheritedDefaultOrigin;
      if (origin) {
        if (!current.defaultOrigin) current = { ...current, defaultOrigin: origin };
        inheritedDefaultOrigin = origin;
      }
      if (index === path.length - 1) return { field: current, path };
      if (current.value === "none") {
        // The Record input semantic owner reports this exact source error.
        // Do not construct a scalar leaf from an invalid required Record.
        return requiredRecordNoneIssue(current.expectedType, current.valueSpan)
          ? { field: current, path, invalid: true }
          : { field: current, path, ast: { kind: "noneLiteral", span: current.valueSpan } };
      }
      const recordType = dslRequiredValueTypeOf(current.expectedType);
      const definition = isDslRecordValueType(recordType)
        ? analysis.definitionsByStatementId.get(recordType.identity ?? "")
        : null;
      if (!definition) return null;
      const nested = parseRecordConstructorFields({ initializer: current.value, initializerSpan: current.valueSpan, definition });
      if (!nested) {
        const parsed = parseScalarExpression(`${" ".repeat(current.valueSpan.start)}${current.value}`, current.valueSpan,
          {rolePostfix:true});
        const selected=parsed.ast?.kind==="collectionIndex"?parsed.ast:
          parsed.ast?.kind==="referenceAccess"?projectAuthoredCollectionIndex(parsed.ast)??projectAuthoredPublicCollectionIndex(parsed.ast):null;
        if(selected){
          // The complete typed Record expression already owns the index,
          // including geometry operands and lexical scope. Defer the leaf
          // to that projection rather than reparsing the scalar index here.
          return {field:current,path,selectedOperand:true};
        }
        if (parsed.ast?.kind !== "reference") return null;
        // Do not re-express an invalid optional whole-Record input as a
        // synthetic scalar property. Reuse the exact lexical owner only;
        // foreign definition origins remain owned by their own semantic pass.
        if (isDslRecordValueType(current.expectedType) && (!origin ||
            analysis.definitionsByStatementIndex.get(origin.statementIndex)?.statementId === origin.recordStatementId)) {
          const lookup = resolveSourceLexicalPath(sourceNamespace, origin?.statementIndex ?? statementIndex,
            parseDslReferenceToken(parsed.ast.name));
          const actual = lookup.kind === "resolved" && lookup.declaration.kind === "recordValue"
            ? analysis.valuesByStatementId.get(lookup.declaration.statementId) : undefined;
          if (requiredRecordReferenceNeedsResolution(actual?.declaredValueType, actual?.typeIdentity,
              current.expectedType.identity, false)) return { field: current, path, invalid: true };
        }
        const names = path.slice(index + 1).map(identity => analysis.definitionsByStatementId.get(identity.recordStatementId)
          ?.fields.find(candidate => candidate.fieldIndex === identity.fieldIndex)?.name);
        if (names.some(name => name === undefined)) return null;
        // The nested field aliases a whole record. Project its remaining
        // scalar path through the ordinary record-property binding adapter.
        return { field: current, path, ast: syntheticRecordField({ name: parsed.ast.name, span: current.valueSpan }, names.join(".")) };
      }
      fields = nested.fields;
    }
    return current ? { field: current, path } : null;
  };

  const fieldNameForPath = (path: readonly RecordFieldIdentity[]) => path.map(segment => {
    const definition = analysis.definitionsByStatementId.get(segment.recordStatementId);
    return definition ? readableRecordFields(definition).find(field => field.fieldIndex === segment.fieldIndex)?.name ?? "" : "";
  }).join(".");

  const computedMemberFor = (field: RecordFieldSemantic) => {
    const owner = analysis.definitionsByStatementId.get(field.identity.recordStatementId);
    const computed = owner?.computedFields?.find(candidate => candidate.fieldIndex === field.fieldIndex);
    return computed && owner ? { computed, owner } : null;
  };

  const appendComputedInitializer = (
    value: RecordValueSemantic,
    bindingId: BindingId,
    path: readonly RecordFieldIdentity[],
    expectedType: ScalarExpressionType,
    member: { computed: RecordComputedFieldSemantic; owner: RecordDefinitionSemantic }
  ) => {
    const { computed, owner } = member;
    const fieldPrefix = path.slice(0, -1);
    if (analysis.definitionsByStatementIndex.get(owner.statementIndex)?.statementId !== owner.statementId) {
      const symbolicReceiverId = recordComputedReceiverKeyFor(owner.statementId);
      const receiverBindings = new Map(scalarRecordFieldPaths(analysis, owner).map(({ path: memberPath }) => [
        recordScalarBindingIdForPath(symbolicReceiverId, memberPath),
        recordScalarBindingIdForPath(value.statementId, [...fieldPrefix, ...memberPath])
      ]));
      foreignDefaultSlots.push({
        bindingId, defaultKey: recordScalarBindingIdFor(symbolicReceiverId, computed.identity),
        statementIndex: value.statementIndex, receiverBindings
      });
      return;
    }
    const span = computed.source.payloadSpans.initializer;
    if (span) initializers.push({
      bindingId, recordValueStatementId: value.statementId, field: computed.identity,
      fieldPath: path, fieldName: computed.name, statementIndex: value.statementIndex,
      sourceOrder: computed.fieldIndex, raw: computed.source.initializer, span, expectedType,
      sourceStatementIndex: owner.statementIndex, computedSource: computed.source,
      computedReceiver: { definition: owner, valueStatementId: value.statementId, fieldPrefix }
    });
  };

  for (const value of values) {
    const inlineCollection = value.inlineCollectionMember
      ? sourceNamespace.geometryArraySemanticAnalysis?.genericValuesByStatementId.get(value.inlineCollectionMember.collectionStatementId)
      : null;
    // Optional record members own lazy singleton descriptors. Seeding their
    // fields as root declarations evaluates unselected collection branches.
    if (value.inlineCollectionMember?.conditional || inlineCollection && isDslOptionalValueType(inlineCollection.valueType.elementType)) continue;
    // A named array owns scalar catalog slot zero. An array-valued record
    // field has no such binding; its inline members start at the next real slot.
    if (inlineCollection && !seedOrderByStatement.has(value.statementIndex)) seedOrderByStatement.set(value.statementIndex, 1);
    const scopeId = sourceNamespace.scopeIndex.scopeOfStatement.get(value.statementIndex);
    if (!scopeId || !value.typeIdentity) {
      unresolvedValueStatementIds.add(value.statementId);
      continue;
    }

    // A generic optional/`??` record is represented by the shared record
    // collection runtime. It has no scalar field backing until a selected
    // record member is projected, so do not seed field bindings that cannot
    // have scalar declarations (and would otherwise poison bindingVersions).
    const indexedCollectionLookup = value.valueExpression?.kind === "collectionIndex"
      ? resolveSourceLexicalPath(
          sourceNamespace,
          value.statementIndex,
          parseDslReferenceToken(value.valueExpression.expression.name)
        )
      : null;
    const isIndexedCollectionCarry = indexedCollectionLookup?.kind === "resolved" &&
      indexedCollectionLookup.declaration.kind === "carry";
    if (
      value.valueExpression?.kind === "none" ||
      value.valueExpression?.kind === "coalesce" ||
      value.valueExpression?.kind === "match" && value.valueExpression.optionalRecordMatch ||
      isIndexedCollectionCarry ||
      isDslOptionalValueType(value.valueExpression?.valueType)
    ) {
      continue;
    }

    const selectedRecordExpression:RecordValueExpressionSemantic|null=value.valueExpression??(value.reference?.deferredLoopMember&&!isDslOptionalValueType(value.declaredValueType)
      ?{kind:"reference",span:value.reference.span,reference:value.reference}:null);
    if (selectedRecordExpression && !value.constructor) {
      const definition = analysis.definitionsByStatementId.get(value.typeIdentity);
      if (!definition) {
        unresolvedValueStatementIds.add(value.statementId);
        continue;
      }
      const fieldBindings = new Map<number, BindingId>();
      const pathBindings = new Map<string, BindingId>();
      let complete = true;
      let diagnosticOwnerAssigned = false;
      const fieldPaths = scalarRecordFieldPaths(analysis, definition);
      // Branch-local nested constructors and whole-Record aliases already
      // own resolved nominal paths in the Module semantic projection.
      // Re-parsing a leaf as a top-level scalar would select a sibling
      // with the same field ordinal, silently changing the value.
      const needsSemanticProjection = recordValueNeedsSemanticProjection(selectedRecordExpression) ||
        (selectedRecordExpression.kind === "if" || selectedRecordExpression.kind === "match") &&
        fieldPaths.some(({ path }) => path.length > 1);
      for (const { field, path, type: expectedType } of fieldPaths) {
        const bindingId = recordScalarBindingIdForPath(value.statementId, path);
        // A selected or aliased record already owns its computed values.
        // Read its actual field rather than constructing a new self receiver.
        const computedMember = computedMemberFor(field);
        const selectedComputed = computedMember && (selectedRecordExpression.kind === "collectionIndex" || selectedRecordExpression.kind === "reference");
        const member = selectedComputed ? null : computedMember;
        const semanticProjection = needsSemanticProjection || selectedComputed;
        const ast = semanticProjection || member ? null : projectRecordFieldExpression(selectedRecordExpression, field, path);
        if (!ast && !semanticProjection && !member) {
          complete = false;
          continue;
        }
        if (path.length === 1) fieldBindings.set(field.fieldIndex, bindingId);
        pathBindings.set(recordFieldPathKey(path), bindingId);
        bindingSeeds.push({
          id: bindingId,
          kind: "typed",
          name: `${value.name}.${fieldNameForPath(path)}`,
          nameSpan: null,
          statementIndex: value.statementIndex,
          sourceOrder: nextSeedOrder(value.statementIndex),
          effectiveScopeId: scopeId,
          visibility: { kind: "typed", scopeId },
          mutability: "const",
          declaredType: expectedType,
          declarationVersionId: recordScalarDeclarationVersionIdForPath(value.statementId, path),
          resolutionMode: "preResolvedOnly",
          catalogOrder: "source"
        });
        if (member) {
          appendComputedInitializer(value, bindingId, path, expectedType, member);
          continue;
        }
        if (semanticProjection) {
          // Resolve all fields on each real constructor before projecting.
          // Neither definition-scope defaults nor typed earlier argument
          // expressions belong in a later field's lexical traversal.
          deferredFieldProjections.push({
            bindingId, recordValueStatementId: value.statementId, fieldName: field.name,
            fieldPath: path, type: expectedType, statementIndex: value.statementIndex
          });
          continue;
        }
        if (!ast) continue;
        const diagnosticOwner = !diagnosticOwnerAssigned;
        diagnosticOwnerAssigned = true;
        initializers.push({
          bindingId,
          recordValueStatementId: value.statementId,
          field: field.identity,
          fieldPath: path,
          fieldName: field.name,
          statementIndex: value.statementIndex,
          sourceOrder: field.fieldIndex,
          raw: "",
          span: selectedRecordExpression.span,
          expectedType,
          ast,
          recordControlFlowProjection: {
            recordValueStatementId: value.statementId,
            diagnosticOwner,
            shells: recordControlFlowShellsFor(selectedRecordExpression)
          }
        });
      }
      if (complete) fieldBindingIdsByValueStatementId.set(value.statementId, fieldBindings);
      if (complete) fieldBindingIdsByAccessPathByValueStatementId.set(value.statementId, pathBindings);
      else unresolvedValueStatementIds.add(value.statementId);
      continue;
    }

    if (value.constructor?.targetTypeIdentity === value.typeIdentity) {
      const fieldBindings = new Map<number, BindingId>();
      const pathBindings = new Map<string, BindingId>();
      const fields = scalarRecordFieldPaths(analysis, analysis.definitionsByStatementId.get(value.typeIdentity)!);
      let complete = true;
      for (const { field, path, type: expectedType } of fields) {
        const member = computedMemberFor(field);
        const constructorField = constructorFieldAtPath(value.constructor.fields, path, value.statementIndex);
        if (constructorField?.invalid || !constructorField && !member) {
          complete = false;
          continue;
        }
        const bindingId = recordScalarBindingIdForPath(value.statementId, path);
        if (path.length === 1) fieldBindings.set(field.fieldIndex, bindingId);
        pathBindings.set(recordFieldPathKey(path), bindingId);
        bindingSeeds.push({
          id: bindingId,
          kind: "typed",
          name: `${value.name}.${fieldNameForPath(path)}`,
          nameSpan: null,
          statementIndex: value.statementIndex,
          sourceOrder: nextSeedOrder(value.statementIndex),
          effectiveScopeId: scopeId,
          visibility: { kind: "typed", scopeId },
          mutability: "const",
          declaredType: expectedType,
          declarationVersionId: recordScalarDeclarationVersionIdForPath(value.statementId, path),
          resolutionMode: "preResolvedOnly",
          catalogOrder: "source"
        });
        if (member && constructorField?.ast?.kind !== "noneLiteral"&&!constructorField?.selectedOperand) {
          appendComputedInitializer(value, bindingId, path, expectedType, member);
          continue;
        }
        if (!constructorField) continue;
        if(constructorField.selectedOperand){
          deferredFieldProjections.push({bindingId,recordValueStatementId:value.statementId,fieldName:field.name,
            fieldPath:path,type:expectedType,statementIndex:value.statementIndex,selectedOperand:true});
          continue;
        }
        if (recordFieldUsesLocalArgument(constructorField.field)) {
          deferredFieldProjections.push({
            bindingId, recordValueStatementId: value.statementId, fieldName: field.name,
            fieldPath: path, type: expectedType, statementIndex: value.statementIndex
          });
          continue;
        }
        const origin = constructorField.field.defaultOrigin;
        // A defining document's statement indexes are never caller indexes.
        // The graph runtime installs its compiled initializer, not source text.
        if (origin && analysis.definitionsByStatementIndex.get(origin.statementIndex)?.statementId !== origin.recordStatementId) {
          if (origin.recordStatementId !== field.identity.recordStatementId || origin.fieldIndex !== field.fieldIndex) {
            // The origin owns a whole record, not this leaf. Project the leaf
            // from the definition-owned semantic tree rather than treating
            // the outer initializer as a scalar or reparsing it in the caller.
            deferredFieldProjections.push({
              bindingId, recordValueStatementId: value.statementId, fieldName: field.name,
              fieldPath: path, type: expectedType, statementIndex: value.statementIndex
            });
            continue;
          }
          foreignDefaultSlots.push({
            bindingId, defaultKey: recordDefaultKeyFor(origin.recordStatementId, origin.fieldIndex),
            statementIndex: value.statementIndex
          });
          continue;
        }
        initializers.push({
          bindingId,
          recordValueStatementId: value.statementId,
          field: field.identity,
          fieldPath: path,
          fieldName: field.name,
          statementIndex: value.statementIndex,
          sourceOrder: field.fieldIndex,
          raw: constructorField.field.value,
          span: constructorField.field.valueSpan,
          ...(constructorField.field.defaultOrigin ? { sourceStatementIndex: constructorField.field.defaultOrigin.statementIndex } : {}),
          ...(!constructorField.field.defaultOrigin && !constructorField.ast && constructorField.field.value !== "none"
            ? { authoredFieldArgument: true as const } : {}),
          ...(constructorField.field.defaultOrigin && !constructorField.ast
            ? { authoredFieldDefault: true as const } : {}),
          expectedType,
          // Omitted optional fields have no authored expression span. Keep
          // the canonical absence AST rather than reparsing the field name.
          ...(constructorField.ast ? { ast: constructorField.ast }
            : constructorField.field.value === "none" ? { ast: { kind: "noneLiteral" as const, span: constructorField.field.valueSpan } } : {})
        });
      }
      if (complete) {
        fieldBindingIdsByValueStatementId.set(value.statementId, fieldBindings);
        fieldBindingIdsByAccessPathByValueStatementId.set(value.statementId, pathBindings);
      } else {
        unresolvedValueStatementIds.add(value.statementId);
      }
      continue;
    }

    if (value.reference?.targetValueStatementId) {
      const target = localRecordAliasTarget(analysis, value);
      if (!target || mandatoryAliasTargets.get(value.statementId) !== target.statementId) {
        unresolvedValueStatementIds.add(value.statementId);
        continue;
      }
      const aliases = pendingAliasesByTarget.get(target.statementId) ?? [];
      aliases.push(value.statementId);
      pendingAliasesByTarget.set(target.statementId, aliases);
      pendingAliasIds.add(value.statementId);
      continue;
    }

    const externalAlias = additionalRecordValueResolver?.(value) ?? null;
    const definition = analysis.definitionsByStatementId.get(value.typeIdentity);
    if (
      externalAlias?.typeIdentity === value.typeIdentity &&
      definition &&
      externalAlias.fieldBindingIdsByFieldIndex.size === readableRecordFields(definition).length &&
      readableRecordFields(definition).every((field) => externalAlias.fieldBindingIdsByFieldIndex.get(field.fieldIndex) !== undefined)
    ) {
      fieldBindingIdsByValueStatementId.set(value.statementId, externalAlias.fieldBindingIdsByFieldIndex);
      continue;
    }

    unresolvedValueStatementIds.add(value.statementId);
  }

  // Project existing field maps through mandatory alias identities. Only
  // concrete backing maps seed the worklist: unbacked chains and SCC cycles
  // remain unresolved, and no aliases acquire producer slots of their own.
  const backed = [...fieldBindingIdsByValueStatementId.keys()];
  for (let cursor = 0; cursor < backed.length; cursor++) {
    const target = backed[cursor]!;
    const fieldBindings = fieldBindingIdsByValueStatementId.get(target)!;
    const pathBindings = fieldBindingIdsByAccessPathByValueStatementId.get(target);
    for (const alias of pendingAliasesByTarget.get(target) ?? []) {
      if (!pendingAliasIds.delete(alias)) continue;
      fieldBindingIdsByValueStatementId.set(alias, fieldBindings);
      if (pathBindings) fieldBindingIdsByAccessPathByValueStatementId.set(alias, pathBindings);
      backed.push(alias);
    }
  }
  for (const alias of pendingAliasIds) unresolvedValueStatementIds.add(alias);

  return {
    bindingSeeds,
    initializers,
    foreignDefaultSlots,
    deferredFieldProjections,
    fieldBindingIdsByValueStatementId,
    fieldBindingIdsByAccessPathByValueStatementId,
    unresolvedValueStatementIds: values.filter(value => unresolvedValueStatementIds.has(value.statementId)).map(value => value.statementId)
  };
};

/**
 * Record-aware branch for the existing source namespace -> scalar catalog
 * adapter. The caller composes this before ordinary scalar source lookup.
 * Dotted names that do not resolve to record values are deliberately ignored.
 */
export const recordScalarSourceBindingResolverFor = ({
  analysis,
  sourceNamespace,
  plan
}: {
  analysis: RecordSemanticAnalysis;
  sourceNamespace: SourceLexicalNamespaceIndex;
  plan: RecordScalarLoweringPlan;
}): SourceNamespaceBindingResolver => (name, statementIndex) => {
  const dot = name.lastIndexOf(".");
  if (dot <= 0 || dot === name.length - 1) return null;
  const baseName = name.slice(0, dot);
  const property = name.slice(dot + 1);

  const lookup = resolveSourceLexicalPath(
    sourceNamespace,
    statementIndex,
    parseDslReferenceToken(baseName)
  );
  if (lookup.kind === "forward") {
    const declaration = lookup.declarations.find((item) => item.kind === "recordValue");
    return declaration
      ? {
          kind: "blocked",
          reason: "forward",
          declarationKind: "recordValue",
          statementId: declaration.statementId
        }
      : null;
  }
  if (lookup.kind === "ambiguous") {
    const declaration = lookup.declarations.find((item) => item.kind === "recordValue");
    return declaration
      ? {
          kind: "blocked",
          reason: "ambiguous",
          declarationKind: "recordValue",
          statementId: declaration.statementId
        }
      : null;
  }
  if (lookup.kind === "invalidTraversal") {
    return lookup.declaration.kind === "recordValue"
      ? {
          kind: "blocked",
          reason: "invalidTraversal",
          declarationKind: "recordValue",
          statementId: lookup.declaration.statementId
        }
      : null;
  }
  if (lookup.kind !== "resolved" || lookup.declaration.kind !== "recordValue") return null;

  const value = analysis.valuesByStatementId.get(lookup.declaration.statementId);
  const definition = value?.typeIdentity
    ? analysis.definitionsByStatementId.get(value.typeIdentity)
    : undefined;
  const member = value?.typeIdentity ? scalarRecordMemberFor(analysis, value.typeIdentity, property) : { kind: "unknown" as const };
  if (!value || !definition || member.kind === "unknown") {
    return {
      kind: "blocked",
      reason: "incompatible",
      declarationKind: "recordValue",
      statementId: lookup.declaration.statementId
    };
  }
  if (member.kind === "invalidTraversal") {
    return {
      kind: "blocked",
      reason: "invalidTraversal",
      declarationKind: "recordValue",
      statementId: lookup.declaration.statementId
    };
  }
  if (member.kind === "nonScalar") return null;
  const receiverBlock = ordinaryScalarRecordReceiverBlock(value);
  if (receiverBlock) {
    return {
      kind: "blocked",
      reason: receiverBlock,
      declarationKind: "recordValue",
      statementId: value.statementId
    };
  }
  const bindingId = recordScalarFieldBindingIdFor(plan, value.statementId, member.fieldPath);
  return bindingId
    ? { kind: "resolved", bindingId, declarationKind: "recordValue" }
    : {
        kind: "blocked",
        reason: "incompatible",
        declarationKind: "recordValue",
        statementId: lookup.declaration.statementId
      };
  };

/**
 * Classifies source-level dotted property nodes that are actually record fields.
 * Non-record bases are intentionally left unclaimed so the existing geometry-property
 * resolver keeps byte-for-byte ownership of those references.
 */
export const resolveRecordScalarProperties = ({
  ast,
  statementIndex,
  analysis,
  sourceNamespace,
  plan,
  skipPropertySpanStarts = new Set<number>(),
  additionalPropertyResolver
}: {
  ast: ScalarExpressionAst;
  statementIndex: number;
  analysis: RecordSemanticAnalysis;
  sourceNamespace: SourceLexicalNamespaceIndex;
  plan: RecordScalarLoweringPlan;
  /** Geometry-builtin operands already claimed by the existing geometry owner. */
  skipPropertySpanStarts?: ReadonlySet<number>;
  additionalPropertyResolver?: (node: Extract<ScalarExpressionAst, { kind: "geometryProperty" }>) => AdditionalRecordScalarPropertyResolution | null;
}): RecordScalarPropertyResolution => {
  const referencesBySpanStart = new Map<number, ScalarExpressionResolvedReference>();
  const dependencies: {
    bindingId: BindingId;
    name: string;
    span: DslSpan;
    access?: RecordScalarFieldAccess;
  }[] = [];
  const accesses: RecordScalarFieldAccess[] = [];
  const issues: RecordScalarPropertyIssue[] = [];

  const claimInvalid = (
    node: Extract<ScalarExpressionAst, { kind: "geometryProperty" }>,
    issue: RecordScalarPropertyIssue
  ) => {
    referencesBySpanStart.set(node.span.start, { kind: "resolvedType", bindingId: null, type: null });
    issues.push(issue);
  };

  const resolveProperty = (node: Extract<ScalarExpressionAst, { kind: "geometryProperty" }>) => {
    if (skipPropertySpanStarts.has(node.span.start)) return;
    const additional = additionalPropertyResolver?.(node) ?? null;
    if (additional) {
      referencesBySpanStart.set(node.span.start, additional.resolution);
      if (additional.dependency) {
        dependencies.push(additional.dependency);
        if(additional.dependency.access) accesses.push(additional.dependency.access);
      }
      if (additional.issue) issues.push(additional.issue);
      return;
    }
    const lookup = resolveSourceLexicalPath(
      sourceNamespace,
      statementIndex,
      parseDslReferenceToken(node.elementName)
    );

    if (lookup.kind === "forward" && lookup.declarations.some((item) => item.kind === "recordValue")) {
      claimInvalid(node, {
        code: "record-value-forward-reference",
        span: node.elementNameSpan,
        message: `record 値「${node.elementName}」はこの位置より後で宣言されているため、まだ参照できません。`,
        presentation: { key: "diagnostic.record-value-forward-reference", parameters: { name: node.elementName } }
      });
      return;
    }
    if (lookup.kind === "ambiguous" && lookup.declarations.some((item) => item.kind === "recordValue")) {
      claimInvalid(node, {
        code: "record-value-ambiguous",
        span: node.elementNameSpan,
        message: `record 値「${node.elementName}」は複数の宣言と一致するため一意に解決できません。`,
        presentation: { key: "diagnostic.record-value-ambiguous", parameters: { name: node.elementName } }
      });
      return;
    }
    if (lookup.kind === "invalidTraversal" && lookup.declaration.kind === "recordValue") {
      claimInvalid(node, {
        code: "record-field-invalid-traversal",
        span: node.elementNameSpan,
        message: `record 値「${lookup.declaration.name}」を namespace として traversal できません。`,
        presentation: { key: "diagnostic.record-field-invalid-traversal", parameters: { target: lookup.declaration.name } }
      });
      return;
    }
    if (lookup.kind !== "resolved" || lookup.declaration.kind !== "recordValue") return;

    const value = analysis.valuesByStatementId.get(lookup.declaration.statementId);
    const definition = value?.typeIdentity
      ? analysis.definitionsByStatementId.get(value.typeIdentity)
      : undefined;
    const member = value?.typeIdentity ? scalarRecordMemberFor(analysis, value.typeIdentity, node.property) : { kind: "unknown" as const };
    if (!value || !definition || member.kind === "unknown") {
      claimInvalid(node, {
        code: "record-field-unknown",
        span: node.propertySpan,
        message: `record「${definition?.name ?? value?.typeReference.sourceName ?? lookup.declaration.name}」に field「${node.property}」はありません。`,
        presentation: {
          key: "diagnostic.record-field-unknown",
          parameters: { record: definition?.name ?? value?.typeReference.sourceName ?? lookup.declaration.name, field: node.property }
        }
      });
      return;
    }
    if (member.kind === "invalidTraversal") {
      claimInvalid(node, {
        code: "record-field-invalid-traversal",
        span: node.propertySpan,
        message: `record field「${node.elementName}.${node.property}」の traversal は無効です。`,
        presentation: { key: "diagnostic.record-field-invalid-traversal", parameters: { target: `${node.elementName}.${node.property}` } }
      });
      return;
    }
    if (member.kind === "nonScalar") return;
    const receiverBlock = ordinaryScalarRecordReceiverBlock(value);
    if (receiverBlock) {
      claimInvalid(node, blockedRecordPropertyIssue(node, receiverBlock));
      return;
    }
    const expectedType = member.type;

    // A coalesced whole-record value is present by construction, but its
    // scalar fields do not have independent backing bindings. Project the
    // field through the existing record collection runtime so the selected
    // branch remains lazy and no optional record is implicitly unwrapped.
    if (value.valueExpression?.kind === "coalesce" || value.valueExpression?.kind === "match" && value.valueExpression.optionalRecordMatch) {
      referencesBySpanStart.set(node.span.start, {
        kind: "resolvedCollectionIndex",
        collectionValueId: recordFieldCollectionValueIdFor(
          recordValueCollectionIdFor([], value.statementId),
          member.field,
          member.fieldPath
        ),
        collectionLength: 1,
        targetSourceOrder: value.statementIndex,
        type: expectedType
      });
      return;
    }

    const bindingId = recordScalarFieldBindingIdFor(plan, value.statementId, member.fieldPath);
    if (!bindingId) {
      claimInvalid(node, {
        code: "record-field-unavailable",
        span: node.span,
        message: `record field「${node.elementName}.${node.property}」はこの実行コンテキストでは利用できません。`,
        presentation: { key: "diagnostic.record-field-unavailable", parameters: { target: `${node.elementName}.${node.property}` } }
      });
      return;
    }

    const access: RecordScalarFieldAccess = {
      recordValueStatementId: value.statementId,
      field: member.field,
      ...(member.fieldPath.length > 1 ? { fieldPath: member.fieldPath } : {}),
      fieldName: member.fieldName,
      bindingId,
      span: node.span,
      baseSpan: node.elementNameSpan,
      propertySpan: node.propertySpan
    };
    referencesBySpanStart.set(node.span.start, {
      kind: "resolvedType",
      bindingId,
      type: expectedType
    });
    accesses.push(access);
    dependencies.push({
      bindingId,
      name: `${node.elementName}.${node.property}`,
      span: node.span,
      access
    });
  };

  const visit = (node: ScalarExpressionAst): void => {
    switch (node.kind) {
      case "referenceAccess": {
        const projected = projectAuthoredConstructionInput(node);
        if (projected) visit(projected);
        else {const ordinal=projectAuthoredLoopMember(node)?.ordinal;if(ordinal)visit(ordinal);}
        return;
      }
      case "geometryProperty":
        resolveProperty(node);
        return;
      case "recordFieldCollectionIndex":
        resolveProperty(node.receiver);
        if (node.receiver.occurrenceIndex) visit(node.receiver.occurrenceIndex);
        visit(node.index);
        return;
      case "optionalMember":
        return;
      case "unary":
        visit(node.operand);
        return;
      case "binary":
        visit(node.left);
        visit(node.right);
        return;
      case "group":
        visit(node.expression);
        return;
      case "valueIf":
        visit(node.condition);
        visit(node.thenBranch);
        if (node.elseBranch) visit(node.elseBranch);
        return;
      case "valueMatch":
        visit(node.scrutinee);
        node.arms.forEach((arm) => visit(arm.expression));
        return;
      case "call":
        node.args.forEach((argument) => visit(argument.expression));
        return;
      default:
        return;
    }
  };

  visit(ast);
  return { referencesBySpanStart, dependencies, accesses, issues };
};

const blockedRecordPropertyIssue = (
  node: Extract<ScalarExpressionAst, { kind: "geometryProperty" }>,
  reason: "forward" | "ambiguous" | "incompatible" | "invalidTraversal" | "private" | "optionalValueRequired"
): RecordScalarPropertyIssue => {
  if (reason === "optionalValueRequired") {
    return {
      code: "module-optional-value-required",
      span: node.span,
      message: `optional record 値「${node.elementName}」は optional member access または明示的な optional 解決が必要です。`,
      presentation: { key: "diagnostic.module-optional-value-required", parameters: { name: node.elementName, target: node.elementName } }
    };
  }
  if (reason === "forward") {
    return {
      code: "record-value-forward-reference",
      span: node.elementNameSpan,
      message: `record 値「${node.elementName}」はこの位置より後で宣言されているため、まだ参照できません。`,
      presentation: { key: "diagnostic.record-value-forward-reference", parameters: { name: node.elementName } }
    };
  }
  if (reason === "ambiguous") {
    return {
      code: "record-value-ambiguous",
      span: node.elementNameSpan,
      message: `record 値「${node.elementName}」は複数の宣言と一致するため一意に解決できません。`,
      presentation: { key: "diagnostic.record-value-ambiguous", parameters: { name: node.elementName } }
    };
  }
  if (reason === "invalidTraversal") {
    return {
      code: "record-field-invalid-traversal",
      span: node.span,
      message: `record field「${node.elementName}.${node.property}」の chained / namespace traversal は v1 では使用できません。`,
      presentation: { key: "diagnostic.record-field-invalid-traversal", parameters: { target: `${node.elementName}.${node.property}` } }
    };
  }
  return {
    code: "record-field-unknown",
    span: node.propertySpan,
    message: `record 値「${node.elementName}」に利用可能な field「${node.property}」はありません。`,
    presentation: {
      key: "diagnostic.record-field-unknown",
      parameters: { record: node.elementName, field: node.property }
    }
  };
};

/**
 * Consumer-side variant that needs no record semantic object. The catalog's
 * source namespace adapter already closes over the exact current record model
 * and lowering plan, and Module scalar runtime preserves that adapter when it
 * rebuilds the combined catalog. This keeps every scalar consumer on one
 * record-property rule without threading record objects through dslDocument.
 */
export const prepareRecordScalarExpressionFromCatalog = ({
  ast,
  statementIndex,
  catalog,
  referenceResolutions,
  skipPropertySpanStarts = new Set<number>(),
  authoredRecordMembers,
  resolveAuthoredRecordMembers = false,
  additionalPropertyIssue
}: {
  ast: ScalarExpressionAst;
  statementIndex: number;
  catalog: BindingCatalog;
  referenceResolutions: readonly (BindingResolution | ScalarExpressionResolvedReference)[];
  skipPropertySpanStarts?: ReadonlySet<number>;
  authoredRecordMembers?: ReadonlyMap<number, Extract<ScalarExpressionAst, { kind: "geometryProperty" }>>;
  resolveAuthoredRecordMembers?: boolean;
  additionalPropertyIssue?: (node: Extract<ScalarExpressionAst, { kind: "geometryProperty" }>) => RecordScalarPropertyIssue | null;
}): PreparedRecordScalarExpression => {
  const referencesBySpanStart = new Map<number, ScalarExpressionResolvedReference>();
  const dependencies: { bindingId: BindingId; name: string; span: DslSpan }[] = [];
  const issues: RecordScalarPropertyIssue[] = [];
  const scopeId = catalog.scopeIndex.scopeOfStatement.get(statementIndex) ?? catalog.scopeIndex.rootScopeId;

  const lookupProperty = (node: Extract<ScalarExpressionAst, { kind: "geometryProperty" }>) =>
    catalog.sourceNamespaceBindingResolver?.(`${node.elementName}.${node.property}`, statementIndex, scopeId);
  const visitProperty = (
    node: Extract<ScalarExpressionAst, { kind: "geometryProperty" }>,
    provenLookup?: SourceNamespaceBindingLookup
  ) => {
    if (skipPropertySpanStarts.has(node.span.start)) return;
    const issue = additionalPropertyIssue?.(node);
    if (issue) {
      referencesBySpanStart.set(node.span.start, { kind: "resolvedType", bindingId: null, type: null });
      issues.push(issue);
      return;
    }
    const lookup = provenLookup ?? lookupProperty(node);
    if (lookup?.kind === "resolved") {
      // Occurrence-qualified construction inputs are not ordinary root slots.
      if (node.occurrenceIndex && isRootNumericConstructionInputBinding(lookup.bindingId)) return;
      const binding = catalog.bindingsById.get(lookup.bindingId);
      if (!binding || binding.kind !== "typed") {
        referencesBySpanStart.set(node.span.start, { kind: "resolvedType", bindingId: null, type: null });
        issues.push({
          code: "record-field-unavailable",
          span: node.span,
          message: `record field「${node.elementName}.${node.property}」の scalar binding を取得できません。`,
          presentation: { key: "diagnostic.record-field-unavailable", parameters: { target: `${node.elementName}.${node.property}` } }
        });
        return;
      }
      referencesBySpanStart.set(node.span.start, {
        kind: "resolvedType",
        bindingId: binding.id,
        type: scalarExpressionTypeOfDslValueType(binding.declaredType)
      });
      dependencies.push({ bindingId: binding.id, name: `${node.elementName}.${node.property}`, span: node.span });
      return;
    }
    if (lookup?.kind === "blocked" && lookup.declarationKind === "recordValue") {
      referencesBySpanStart.set(node.span.start, { kind: "resolvedType", bindingId: null, type: null });
      issues.push(blockedRecordPropertyIssue(node, lookup.reason));
    }
  };

  const projectedRecordMembers = new Map<number, Extract<ScalarExpressionAst, { kind: "geometryProperty" }>>();
  const classify = (node: ScalarExpressionAst, boundNames: ReadonlySet<string> = new Set()): void => {
    switch (node.kind) {
      case "referenceAccess": {
        const projected = authoredRecordMembers?.get(node.span.start) ?? projectAuthoredConstructionInput(node);
        if (!projected && resolveAuthoredRecordMembers && node.postfix.every(part => part.kind === "member")) {
          // A dot is not an owner proof. Reuse only the canonical Record
          // field decision, leaving geometry and other member lanes intact.
          const member = projectAuthoredOrdinaryMember(node);
          const lookup = member && !boundNames.has(member.elementName) ? lookupProperty(member) : null;
          if (member && lookup?.declarationKind === "recordValue") {
            projectedRecordMembers.set(node.span.start, member);
            visitProperty(member, lookup);
            return;
          }
        }
        if (projected) classify(projected, boundNames);
        else {
          // Every authored index is a scalar expression even when the
          // receiver is a generated drawable, not a Record. Resolve its
          // exact input/field bindings before the common rewrite.
          for (const part of node.postfix) if (part.kind === "index") classify(part.index, boundNames);
        }
        return;
      }
      case "geometryProperty":
        visitProperty(node);
        if (node.occurrenceIndex) classify(node.occurrenceIndex, boundNames);
        return;
      case "recordFieldCollectionIndex":
        visitProperty(node.receiver);
        if (node.receiver.occurrenceIndex) classify(node.receiver.occurrenceIndex, boundNames);
        classify(node.index, boundNames);
        return;
      case "optionalMember":
        return;
      case "unary": classify(node.operand, boundNames); return;
      case "binary": classify(node.left, boundNames); classify(node.right, boundNames); return;
      case "group": classify(node.expression, boundNames); return;
      case "valueIf": classify(node.condition, boundNames); classify(node.thenBranch, boundNames); if (node.elseBranch) classify(node.elseBranch, boundNames); return;
      case "valueMatch":
        classify(node.scrutinee, boundNames);
        for (const arm of node.arms) {
          classify(arm.expression, arm.binder ? new Set([...boundNames, arm.binder]) : boundNames);
        }
        return;
      case "collectionIndex": classify(node.index, boundNames); return;
      case "call": node.args.forEach((argument) => classify(argument.expression, boundNames)); return;
      default: return;
    }
  };
  classify(ast);

  const references: (BindingResolution | ScalarExpressionResolvedReference)[] = [];
  let referenceCursor = 0;
  const rewrite = (node: ScalarExpressionAst, boundNames: ReadonlySet<string> = new Set()): ScalarExpressionAst => {
    switch (node.kind) {
      case "reference": {
        if (node.localArgumentDotSpan) return node;
        if (boundNames.has(node.name)) return node;
        const resolution = referenceResolutions[referenceCursor];
        if (!resolution) throw new Error(`recordScalarLowering: no resolution supplied for @${node.name} at ${node.span.start}`);
        referenceCursor += 1;
        references.push(resolution);
        return node;
      }
      case "referenceAccess": {
        const projected = authoredRecordMembers?.get(node.span.start) ?? projectedRecordMembers.get(node.span.start)
          ?? projectAuthoredConstructionInput(node);
        if (projected) return rewrite(projected, boundNames);
        // The drawable binding collector already captured index dependencies.
        // Preserve their order even for an access the semantic owner rejects.
        return { ...node, postfix: node.postfix.map(part => part.kind === "index"
          ? { ...part, index: rewrite(part.index, boundNames) } : part) };
      }
      case "geometryProperty": {
        const resolution = referencesBySpanStart.get(node.span.start);
        if (!resolution || resolution.kind !== "resolvedType") {
          return node.occurrenceIndex ? { ...node, occurrenceIndex: rewrite(node.occurrenceIndex, boundNames) } : node;
        }
        references.push(resolution);
        return {
          kind: "reference",
          span: node.span,
          nameSpan: { start: node.elementNameSpan.start, end: node.propertySpan.end },
          name: `${node.elementName}.${node.property}`
        };
      }
      case "collectionIndex": {
        const resolution = referenceResolutions[referenceCursor];
        if (!resolution) throw new Error(`recordScalarLowering: no resolution supplied for collection index at ${node.span.start}`);
        referenceCursor += 1;
        references.push(resolution);
        return { ...node, index: rewrite(node.index, boundNames) };
      }
      case "recordFieldCollectionIndex":
        {
          const occurrenceIndex = node.receiver.occurrenceIndex
            ? rewrite(node.receiver.occurrenceIndex, boundNames)
            : undefined;
          // Catalog-only consumers do not have the closed record-collection
          // resolver used by Module/root scalar declarations. Preserve the
          // reference sequence with a type-null slot so unsupported hosts can
          // report a normal unresolved/type-mismatch result instead of
          // shifting the following index expression's references.
          references.push({ kind: "resolvedType", bindingId: null, type: null });
          return {
            ...node,
            receiver: {
              ...node.receiver,
              ...(occurrenceIndex ? { occurrenceIndex } : {})
            },
            index: rewrite(node.index, boundNames)
          };
        }
      case "optionalMember":
        return node;
      case "unary": return { ...node, operand: rewrite(node.operand, boundNames) };
      case "binary": return { ...node, left: rewrite(node.left, boundNames), right: rewrite(node.right, boundNames) };
      case "group": return { ...node, expression: rewrite(node.expression, boundNames) };
      case "valueIf": return {
        ...node,
        condition: rewrite(node.condition, boundNames),
        thenBranch: rewrite(node.thenBranch, boundNames),
        elseBranch: node.elseBranch ? rewrite(node.elseBranch, boundNames) : null
      };
      case "valueMatch": return {
        ...node,
        scrutinee: rewrite(node.scrutinee, boundNames),
        arms: node.arms.map((arm) => ({
          ...arm,
          expression: rewrite(arm.expression, arm.binder ? new Set([...boundNames, arm.binder]) : boundNames)
        }))
      };
      case "call": return { ...node, args: node.args.map((argument) => ({ ...argument, expression: rewrite(argument.expression, boundNames) })) };
      default: return node;
    }
  };
  const rewritten = rewrite(ast);
  if (referenceCursor !== referenceResolutions.length) {
    throw new Error(`recordScalarLowering: ${referenceResolutions.length - referenceCursor} unconsumed scalar reference resolution(s)`);
  }
  return {
    ast: rewritten,
    references,
    referencesBySpanStart,
    dependencies,
    accesses: [],
    issues
  };
};

export const resolveComputedRecordSelf = (
  receiver: RecordComputedReceiver,
  node: Extract<ScalarExpressionAst, { kind: "geometryProperty" }>,
  analysis: RecordSemanticAnalysis,
  plan: RecordScalarLoweringPlan,
  allowOptionalTraversal = false
): AdditionalRecordScalarPropertyResolution | null => {
  if (node.elementName !== "self") return null;
  const member = node.occurrenceIndex ? null :
    resolveRecordMember(receiver.definition, id => analysis.definitionsByStatementId.get(id), node.property, allowOptionalTraversal);
  const path = member?.type && !member.property && member.collectionIndex === undefined
    ? [...receiver.fieldPrefix, ...member.fieldPath] : null;
  const bindingId = path ? receiver.validationOnly
    ? recordScalarBindingIdForPath(receiver.valueStatementId, path)
    : plan.fieldBindingIdsByAccessPathByValueStatementId.get(receiver.valueStatementId)?.get(recordFieldPathKey(path))
    : undefined;
  if (bindingId && member?.type) return {
    resolution: { kind: "resolvedType", bindingId, type: member.type },
    dependency: { bindingId, name: `self.${node.property}`, span: node.span }
  };
  return {
    resolution: { kind: "resolvedType", bindingId: null, type: null },
    issue: {
      code: "record-computed-invalid-self-member", span: node.propertySpan,
      message: `計算フィールドの「self.${node.property}」を解決できません。`,
      presentation: { key: "diagnostic.record-computed-invalid-self-member", parameters: { field: node.property } }
    }
  };
};

/** A computed self field is a nominal field slot, including optional
 * presence already encoded by the flattened scalar field binding. Validate
 * every guard against its receiver before using that same slot. */
export const resolveComputedRecordSelfGuarded = (
  receiver: RecordComputedReceiver,
  node: Extract<ScalarExpressionAst, {kind:"optionalMember"}>,
  analysis: RecordSemanticAnalysis,
  plan: RecordScalarLoweringPlan
): {property:Extract<ScalarExpressionAst,{kind:"geometryProperty"}>;resolution:AdditionalRecordScalarPropertyResolution}|null => {
  const members:string[]=[];
  let base:ScalarExpressionAst=node;
  while(base.kind==="optionalMember"){members.unshift(base.member);base=base.receiver;}
  if(base.kind!=="geometryProperty" || base.elementName!=="self") return null;
  const property={...base,span:node.span,property:[base.property,...members].join("."),
    propertySpan:{start:base.propertySpan.start,end:node.memberSpan.end}};
  let prior=base.property, traversed=false;
  for(const member of members){
    const resolved=resolveRecordMember(receiver.definition,id=>analysis.definitionsByStatementId.get(id),prior,traversed);
    if(!resolved||!isDslOptionalValueType(resolved.valueType)||!isDslRecordValueType(dslRequiredValueTypeOf(resolved.valueType))||
        member.includes(".")||member.includes("[")){
      return {property,resolution:{resolution:{kind:"resolvedType",bindingId:null,type:null},
        issue:{code:"record-computed-invalid-self-member",span:node.memberSpan,
          message:"計算フィールドの optional self member の受け手または field が不正です。",
          presentation:{key:"diagnostic.record-computed-invalid-self-member",parameters:{field:property.property}}}}};
    }
    prior+=`.${member}`;traversed=true;
  }
  const resolution=resolveComputedRecordSelf(receiver,property,analysis,plan,true);
  return resolution?{property,resolution}:null;
};

/**
 * Rewrites only record-owned dotted property syntax to the ordinary scalar
 * reference AST shape. Existing geometry properties remain unchanged.
 * `referenceResolutions` corresponds only to the source AST's original
 * `reference` nodes; record-property resolutions are inserted into the
 * rewritten traversal at their source position.
 */
export const prepareRecordScalarExpression = ({
  ast,
  statementIndex,
  analysis,
  sourceNamespace,
  plan,
  referenceResolutions,
  collectionIndexResolutionSpanStarts,
  skipPropertySpanStarts,
  additionalPropertyResolver,
  additionalOptionalMemberResolver, authoredOrdinaryMemberProof, authoredOrdinaryMemberAuthority
}: {
  ast: ScalarExpressionAst;
  statementIndex: number;
  analysis: RecordSemanticAnalysis;
  sourceNamespace: SourceLexicalNamespaceIndex;
  plan: RecordScalarLoweringPlan;
  referenceResolutions: readonly (BindingResolution | ScalarExpressionResolvedReference)[];
  collectionIndexResolutionSpanStarts?: ReadonlySet<number>;
  skipPropertySpanStarts?: ReadonlySet<number>;
  additionalPropertyResolver?: (node: Extract<ScalarExpressionAst, { kind: "geometryProperty" }>) => AdditionalRecordScalarPropertyResolution | null;
  authoredOrdinaryMemberProof?: (spanStart:number) => AuthoredRecordFieldProof | undefined;
  authoredOrdinaryMemberAuthority?: (spanStart:number) => Parameters<typeof resolveAuthoredRecordFieldBacking>[0]["authority"];
  additionalOptionalMemberResolver?: (node:Extract<ScalarExpressionAst,{kind:"optionalMember"}>)=>{property:Extract<ScalarExpressionAst,{kind:"geometryProperty"}>;resolution:AdditionalRecordScalarPropertyResolution}|null;
}): PreparedRecordScalarExpression => {
  type PropertyNode = Extract<ScalarExpressionAst, { kind: "geometryProperty" }>;
  // The initial property walk already emits dependencies for these exact
  // authored nodes. Rewriting the same node reuses that resolution rather
  // than treating it as a second occurrence (even if neighboring reads
  // resolve to the same binding). Rewrite-only nodes retain their own edge.
  const scannedAdditionalProperties = new WeakMap<PropertyNode, AdditionalRecordScalarPropertyResolution>();
  const resolveOwnedProperty = (node:PropertyNode) => {
    const proof=authoredOrdinaryMemberProof?.(node.span.start);
    return proof?.recordFieldSource ? resolveAuthoredRecordFieldBacking({node,proof,authority:authoredOrdinaryMemberAuthority?.(node.span.start),analysis,plan})
      : additionalPropertyResolver?.(node) ?? null;
  };
  const propertyResolution = resolveRecordScalarProperties({
    ast,
    statementIndex,
    analysis,
    sourceNamespace,
    plan,
    ...(skipPropertySpanStarts ? { skipPropertySpanStarts } : {}),
    additionalPropertyResolver: additionalPropertyResolver || authoredOrdinaryMemberProof ? node => {
      const resolved = resolveOwnedProperty(node);
      if (resolved) scannedAdditionalProperties.set(node, resolved);
      return resolved;
    } : undefined
  });
  const additionalPropertiesBySpanStart = new Map<number, AdditionalRecordScalarPropertyResolution>();
  const resolveAdditionalProperty = (node: PropertyNode) => {
    const scanned = scannedAdditionalProperties.get(node);
    if (scanned) return scanned;
    const existing = additionalPropertiesBySpanStart.get(node.span.start);
    if (existing) return existing;
    const resolved = resolveOwnedProperty(node);
    if (resolved) additionalPropertiesBySpanStart.set(node.span.start, resolved);
    return resolved;
  };
  const references: (BindingResolution | ScalarExpressionResolvedReference)[] = [];
  let referenceCursor = 0;

  const rewrite = (node: ScalarExpressionAst, boundNames: ReadonlySet<string> = new Set()): ScalarExpressionAst => {
    switch (node.kind) {
      case "reference": {
        if (node.localArgumentDotSpan || boundNames.has(node.name)) return node;
        const resolution = referenceResolutions[referenceCursor];
        if (!resolution) {
          throw new Error(`recordScalarLowering: no resolution supplied for @${node.name} at ${node.span.start}`);
        }
        referenceCursor += 1;
        references.push(resolution);
        return node;
      }
      case "referenceAccess": {
        const projected = projectAuthoredConstructionInput(node);
        if(projected)return rewrite(projected,boundNames);
        return projectAuthoredLoopMember(node)?{...node,postfix:node.postfix.map(part=>part.kind==="index"?{...part,index:rewrite(part.index,boundNames)}:part)}:node;
      }
      case "geometryProperty": {
        const additional = resolveAdditionalProperty(node);
        const resolution = additional?.resolution ?? propertyResolution.referencesBySpanStart.get(node.span.start);
        if (resolution?.kind === "resolvedCollectionIndex") {
          const staticCollectionIndex = additional?.collectionIndex;
          const indexSpan = staticCollectionIndex === undefined
            ? node.span
            : (() => {
                const match = /\[(\d+)\]$/.exec(node.property);
                return match
                ? {
                      start: node.propertySpan.end - 1 - match[1]!.length,
                      end: node.propertySpan.end - 1
                    }
                  : node.span;
              })();
          references.push(resolution);
          return {
            kind: "collectionIndex",
            span: node.span,
            nameSpan: { start: node.elementNameSpan.start, end: node.propertySpan.end },
            name: node.elementName,
            index: node.occurrenceIndex
              ? rewrite(node.occurrenceIndex)
              : { kind: "numberLiteral", span: indexSpan, value: staticCollectionIndex ?? 0 }
          };
        }
        if (!resolution || resolution.kind !== "resolvedType") {
          const occurrenceIndex = node.occurrenceIndex
            ? rewrite(node.occurrenceIndex, boundNames)
            : undefined;
          return occurrenceIndex ? { ...node, occurrenceIndex } : node;
        }
        if (node.occurrenceIndex) rewrite(node.occurrenceIndex, boundNames);
        references.push(resolution);
        return {
          kind: "reference",
          span: node.span,
          nameSpan: { start: node.elementNameSpan.start, end: node.propertySpan.end },
          name: `${node.elementName}.${node.property}`
        };
      }
      case "unary":
        return { ...node, operand: rewrite(node.operand, boundNames) };
      case "binary":
        return { ...node, left: rewrite(node.left, boundNames), right: rewrite(node.right, boundNames) };
      case "group":
        return { ...node, expression: rewrite(node.expression, boundNames) };
      case "valueIf":
        return {
          ...node,
          condition: rewrite(node.condition, boundNames),
          thenBranch: rewrite(node.thenBranch, boundNames),
          elseBranch: node.elseBranch ? rewrite(node.elseBranch, boundNames) : null
        };
      case "valueMatch":
        return {
          ...node,
          scrutinee: rewrite(node.scrutinee, boundNames),
          arms: node.arms.map((arm) => ({
            ...arm,
            expression: rewrite(arm.expression, arm.binder ? new Set([...boundNames, arm.binder]) : boundNames)
          }))
        };
      case "collectionIndex": {
        if (boundNames.has(node.name)) {
          if (collectionIndexResolutionSpanStarts?.has(node.span.start)) {
            const resolution = referenceResolutions[referenceCursor];
            if (resolution?.kind !== "resolvedCollectionIndex") {
              throw new Error(`recordScalarLowering: no collection match resolution supplied at ${node.span.start}`);
            }
            referenceCursor += 1;
            references.push(resolution);
          }
          return { ...node, index: rewrite(node.index, boundNames) };
        }
        const resolution = referenceResolutions[referenceCursor];
        if (!resolution) throw new Error(`recordScalarLowering: no resolution supplied for collection index at ${node.span.start}`);
        referenceCursor += 1;
        references.push(resolution);
        return { ...node, index: rewrite(node.index, boundNames) };
      }
      case "recordFieldCollectionIndex": {
        const occurrenceIndex = node.receiver.occurrenceIndex
          ? rewrite(node.receiver.occurrenceIndex, boundNames)
          : undefined;
        const resolution = referenceResolutions[referenceCursor];
        if (resolution?.kind !== "resolvedCollectionIndex") {
          throw new Error(`recordScalarLowering: no record-field collection resolution supplied at ${node.span.start}`);
        }
        referenceCursor += 1;
        references.push(resolution);
        return {
          ...node,
          receiver: {
            ...node.receiver,
            ...(occurrenceIndex
              ? { occurrenceIndex }
              : {})
          },
          index: rewrite(node.index, boundNames)
        };
      }
      case "optionalMember": {
        const guarded=additionalOptionalMemberResolver?.(node);
        if(!guarded)return node;
        additionalPropertiesBySpanStart.set(node.span.start,guarded.resolution);
        return rewrite(guarded.property,boundNames);
      }
      case "call":
        return {
          ...node,
          args: node.args.map((argument) => ({ ...argument, expression: rewrite(argument.expression, boundNames) }))
        };
      default:
        return node;
    }
  };

  const rewritten = rewrite(ast);
  if (referenceCursor !== referenceResolutions.length) {
    throw new Error(
      `recordScalarLowering: ${referenceResolutions.length - referenceCursor} unconsumed scalar reference resolution(s)`
    );
  }
  return {
    ...propertyResolution,
    ast: rewritten,
    references,
    issues: [...propertyResolution.issues,...[...additionalPropertiesBySpanStart.values()].flatMap(property=>property.issue?[property.issue]:[])],
    dependencies: [
      ...propertyResolution.dependencies,
      ...[...additionalPropertiesBySpanStart.values()].flatMap((property) => property.dependency ? [property.dependency] : [])
    ]
  };
};

/** A composed field expression can combine tokens from different source
 * statements. The typechecker indexes expression occurrences by span start.
 * Give a projected default a disjoint virtual interval before composing it
 * with the caller's condition or arms. Canonical target metadata keeps its
 * original, qualified source ownership; the definition's own AST is unchanged. */
const shiftRecordDefaultOperand = (expression: ModuleScalarExpressionSemantic, offset: number): ModuleScalarExpressionSemantic => {
  const shift = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(shift);
    if (!value || typeof value !== "object") return value;
    const object = value as Record<string, unknown>;
    if (Object.keys(object).length === 2 && typeof object.start === "number" && typeof object.end === "number") {
      return { start: object.start + offset, end: object.end + offset };
    }
    return Object.fromEntries(Object.entries(object).map(([key, item]) => [key, key === "target" ? item
      : key === "localArgumentOccurrences" && item instanceof Map
        ? new Map([...item].map(([start, prior]) => [start + offset, shift(prior)]))
        : shift(item)]));
  };
  return shift(expression) as ModuleScalarExpressionSemantic;
};

const projectedRecordScalarMetadata = (expressions: readonly ModuleScalarExpressionSemantic[]) => {
  const localArgumentOccurrences = new Map(expressions.flatMap(operand => [...(operand.localArgumentOccurrences ?? [])]));
  const optionalMembers = expressions.flatMap(operand => operand.optionalMembers ?? []);
  return {
    references: expressions.flatMap(operand => operand.references),
    geometryProperties: expressions.flatMap(operand => operand.geometryProperties),
    geometryBuiltinArguments: expressions.flatMap(operand => operand.geometryBuiltinArguments),
    ...(optionalMembers.length ? { optionalMembers } : {}),
    ...(localArgumentOccurrences.size ? { localArgumentOccurrences } : {})
  };
};

type RecordProjectionPosition = { next: number };

/** Shared semantic field projection for Module analysis and lazy constructors.
 * A nested record reference retains its original owner and remaining field path. */
export const moduleRecordFieldExpressionFor = (
  expression: ModuleRecordValueExpressionSemantic,
  field: { identity: RecordFieldIdentity; name: string; type: ScalarExpressionType; fieldPath?: readonly RecordFieldIdentity[] },
  position?: RecordProjectionPosition,
  inheritedDefault = false
): ModuleScalarExpressionSemantic | null => {
  const fieldPath = field.fieldPath ?? [field.identity];
  if (expression.kind === "constructor") {
    const current = expression.constructor.fields.find(candidate => candidate.field.fieldIndex === fieldPath[0]?.fieldIndex);
    const fromDefault = inheritedDefault || Boolean(current?.defaultOrigin);
    if (fieldPath.length === 1) {
      const operand = current?.expression;
      if (!operand || !position || !fromDefault) return operand ?? null;
      const offset = position.next - operand.ast.span.start;
      position.next = operand.ast.span.end + offset + 1;
      return shiftRecordDefaultOperand(operand, offset);
    }
    const nested = current?.valueExpression;
    return nested?.kind === "record" && nested.expression
      ? moduleRecordFieldExpressionFor(nested.expression, { ...field, fieldPath: fieldPath.slice(1) }, position, fromDefault) : null;
  }
  if (expression.kind === "reference" || expression.kind === "collectionIndex") {
    const reference = expression.reference;
    const sourceFieldPath = [...(reference.fieldProjection?.fields.map(field => field.identity) ?? []), ...fieldPath];
    if (!reference.target) return null;
    if(reference.target.kind==="loopMemberRecord"){
      const target=reference.target,source=target.source,access=source.access;
      const ast:Extract<ScalarExpressionAst,{kind:"referenceAccess"}>={kind:"referenceAccess",span:reference.span,receiver:access.receiver,
        postfix:[...(access.ordinal?[{kind:"index" as const,range:access.ordinal.span,index:access.ordinal}]:[]),
          {kind:"member",optional:false,name:"loop",markerRange:access.markerSpan,nameRange:access.markerSpan},
          {kind:"member",optional:false,name:access.binderName,markerRange:access.binderSpan,nameRange:access.binderSpan},...access.suffix]};
      return {ast,type:field.type,references:target.index?.references??[],geometryProperties:target.index?.geometryProperties??[],
        geometryBuiltinArguments:target.index?.geometryBuiltinArguments??[],
        loopMemberReferences:[{span:reference.span,target:{...source,projectedType:field.type,
          projectedRecordFieldPath:[...source.fieldOccurrences.map(site=>site.field),...sourceFieldPath]}},...(target.index?.loopMemberReferences??[])]};
    }
    if (reference.target.kind === "recordCollectionIndex" &&
        (!reference.target.members || reference.target.index.ast.kind !== "numberLiteral")) {
      const collectionValueId = `record-field-collection:${JSON.stringify(
        fieldPath.length === 1
          ? [reference.target.collectionValueId, field.identity.recordStatementId, field.identity.fieldIndex]
          : [reference.target.collectionValueId, "path", fieldPath.map((candidate) => [candidate.recordStatementId, candidate.fieldIndex])]
      )}`;
      const baseName = reference.source.trim().replace(/^@/, "");
      return {
        ast: {
          kind: "collectionIndex",
          span: reference.span,
          nameSpan: reference.span,
          name: baseName,
          index: reference.target.index.ast
        },
        type: field.type,
        references: [{
          name: baseName,
          nameSpan: reference.span,
          span: reference.span,
          target: null,
          resolution: "resolved",
          collectionValueId,
          collectionLength: reference.target.collectionLength,
          targetSourceOrder: reference.target.targetSourceOrder,
          collectionElementType: field.type
        }, ...reference.target.index.references],
        geometryProperties: reference.target.index.geometryProperties,
        geometryBuiltinArguments: reference.target.index.geometryBuiltinArguments,
        ...(reference.target.index.optionalMembers?{optionalMembers:reference.target.index.optionalMembers}:{}),
        ...(reference.target.index.authoredReferenceRoles?{authoredReferenceRoles:true as const}:{})
      };
    }
    const baseName = reference.source.trim().replace(/^@/, "");
    const target: ModuleRecordFieldSourceTarget = {
      kind: "recordField",
      record: reference.target,
      field: field.identity,
      fieldName: field.name,
      valueType: field.type,
      type: field.type,
      ...(sourceFieldPath.length > 1 ? { fieldPath: sourceFieldPath } : {})
    };
    return {
      ast: {
        kind: "geometryProperty",
        span: reference.span,
        elementNameSpan: reference.span,
        propertySpan: reference.span,
        elementName: baseName,
        property: field.name
      },
      type: field.type,
      references: [{
          name: `${baseName}.${field.name}`,
        nameSpan: reference.span,
        span: reference.span,
        target,
        resolution: "resolved"
      }],
      geometryProperties: [{
        geometryName: baseName,
        property: field.name,
        elementNameSpan: reference.span,
        propertySpan: reference.span,
        span: reference.span,
        target,
        type: field.type,
        resolution: "resolved"
      }],
      geometryBuiltinArguments: []
    };
  }
  if (expression.kind === "if") {
    const virtual = position ?? { next: expression.span.end + 1 };
    const thenBranch = expression.thenBranch ? moduleRecordFieldExpressionFor(expression.thenBranch, field, virtual, inheritedDefault) : null;
    const elseBranch = expression.elseBranch ? moduleRecordFieldExpressionFor(expression.elseBranch, field, virtual, inheritedDefault) : null;
    return expression.condition && thenBranch && elseBranch
      ? {
          ast: {
            kind: "valueIf",
            span: expression.span,
            condition: expression.condition.ast,
            thenBranch: thenBranch.ast,
            elseBranch: elseBranch.ast
          },
          type: field.type,
          ...projectedRecordScalarMetadata([expression.condition, thenBranch, elseBranch])
        }
      : null;
  }
  if (expression.kind === "none") return { ast: { kind: "noneLiteral", span: expression.span }, type: field.type,
    references: [], geometryProperties: [], geometryBuiltinArguments: [] };
  if (expression.kind === "coalesce") return null;
  const virtual = position ?? { next: expression.span.end + 1 };
  const arms = expression.arms.map((arm) => ({
    label: arm.label,
    labelSpan: arm.labelSpan,
    expression: arm.expression ? moduleRecordFieldExpressionFor(arm.expression, field, virtual, inheritedDefault) : null
  }));
  return expression.scrutinee && arms.every((arm) => arm.expression)
    ? {
        ast: {
          kind: "valueMatch",
          span: expression.span,
          scrutinee: expression.scrutinee.ast,
          arms: arms.map((arm, index) => recordScalarMatchArmFor(
            expression.arms[index]!,
            arm.expression!.ast
          ))
        },
        type: field.type,
        ...projectedRecordScalarMetadata([expression.scrutinee, ...arms.map(arm => arm.expression!)])
      }
    : null;
};
