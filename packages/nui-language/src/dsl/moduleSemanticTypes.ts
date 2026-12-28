import type { DslGeometryDeclarationCategory } from "./dslConstructions";
import type { DslDiagnostic, DslModuleExportEntry, DslModuleParameterType, DslSpan, DslStatement } from "./dslTypes";
import type { DslArrayValueType, DslNonArrayValueType, DslValueType } from "./dslValueTypes";
import type { DslArrayLiteralValue, DslArraySemanticValue } from "./geometryArraySemantics";
import type { GenericArraySourceTarget } from "./geometryArraySemanticAnalysis";
import type { AuthoredLoopMemberAccess, ScalarExpressionAst } from "../scalars/expressionAst";
import type { ScalarExpressionType, ScalarType } from "../scalars/types";
import type { BindingId } from "../scalars/bindingCatalog";
import type { StatementIdentity } from "../document/statementIdentity";
import type { ScopeId } from "../scalars/lexicalScopeIndex";
import type { ModuleGeometryInterfaceType } from "./moduleGeometryInterfaces";
import type { ModuleDocumentationMetadata } from "./moduleDocumentation";
import type {
  DocumentId,
  DocumentQualifiedSemanticIdentity,
  DocumentQualifiedSourceLocation,
  DocumentSourceIdentity
} from "../document/multiDocumentPrimitives";
import type {
  SourceLexicalExternalNamespaceMember,
  SourceLexicalExternalNamespaceResolver
} from "./sourceLexicalNamespaceIndex";
import type {
  RecordConstructorFieldSemantic,
  RecordDefinitionSemantic,
  RecordFieldIdentity,
  RecordTypeIdentity,
  RecordValueSemantic
} from "./recordSemanticAnalysis";
import type { ModuleScalarReferenceResolution } from "./moduleScalarExpression";

export type ModuleParameterSlot = {
  definitionStatementId: StatementIdentity;
  parameterIndex: number;
  /** Present when this semantic result is owned by a multi-document source. */
  definitionIdentity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
};

export type ModuleRecordSourceTarget = (
  | {
      kind:"loopMemberRecord";
      source:LoopMemberSourceTarget;
      index:ModuleScalarExpressionSemantic|null;
      typeIdentity:RecordTypeIdentity;
    }
  | {
      kind: "recordCollectionIndex";
      collectionValueId: string;
      collectionLength: number | null;
      targetSourceOrder: number;
      typeIdentity: RecordTypeIdentity;
      index: ModuleScalarExpressionSemantic;
      /** Exact consumer identity for a direct optional Record field read. */
      directOptionalRead?: { statementId: StatementIdentity; statementIndex: number };
      /** The declaration-backed collection binding whose member is selected. */
      collectionTarget: ModuleScalarSourceTarget;
      source: string;
      referenceSpan: DslSpan;
      nameSpan: DslSpan;
      /** Statically known record members are retained for field-backing
       * resolution. Dynamic indexes are evaluated by the runtime owner. */
      members?: readonly (Extract<ModuleRecordSourceTarget, { kind: "recordValue" }> | null)[];
    }
  | {
      kind: "recordValue";
      statementId: StatementIdentity;
      statementIndex: number;
      typeIdentity: RecordTypeIdentity;
      identity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
      /** Keeps the established whole-record target aware of the one
       * coalescing shape that needs collection-backed field projection. */
      valueExpressionKind?: "coalesce" | "match";
    }
  | {
      /** Immutable nominal-record binder owned by a record collection map. */
      kind: "recordValueForBinder";
      binderId: BindingId;
      statementId: StatementIdentity;
      statementIndex: number;
      name: string;
      typeIdentity: RecordTypeIdentity;
    }
  | (ModuleParameterSlot & {
      kind: "recordParameter";
      typeIdentity: RecordTypeIdentity;
    })
  | {
      kind: "deferredModuleRecordExport";
      instanceStatementId: StatementIdentity;
      instanceStatementIndex: number;
      instanceName: string;
      exportName: string;
      exportedStatementId: StatementIdentity;
      exportedStatementIndex: number;
      typeIdentity: RecordTypeIdentity;
      instanceIdentity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
      exportedIdentity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
      referenceSpan: DslSpan;
      instanceSpan: DslSpan;
      memberSpan: DslSpan;
    }) & {
      /** Source ownership of a selected optional match alias. Evaluation
       * continues to use the resolved backing Record target. */
      sourceLocalMatchBinderId?: BindingId;
    };

export type ModuleRecordFieldSourceTarget = {
  kind: "recordField";
  record: ModuleRecordSourceTarget;
  field: RecordFieldIdentity;
  fieldName: string;
  /** Canonical immutable field type; scalar consumers use `type` below. */
  valueType: DslValueType;
  type: ScalarExpressionType | null;
  /** Intermediate record fields when a member access is nested. */
  fieldPath?: readonly RecordFieldIdentity[];
  collectionIndex?: number;
  /** Resolved path through the indexed collection field, before its member fields. */
  collectionFieldPath?: readonly RecordFieldIdentity[];
  /** Geometry property after the field has yielded a geometry value. */
  property?: string;
};

/** Geometry/record/collection projection of a record field. It is kept
 * separate from `recordField` because scalar expression consumers require a
 * scalar `type`, while geometry references require the immutable field value. */
export type ModuleRecordFieldValueSourceTarget = {
  kind: "recordFieldValue";
  record: ModuleRecordSourceTarget;
  field: RecordFieldIdentity;
  fieldName: string;
  valueType: DslValueType;
  fieldPath?: readonly RecordFieldIdentity[];
  collectionIndex?: number;
  pointKey?: string;
  stagePath?: readonly string[];
};

export type ModuleScalarSourceTarget =
  | (ModuleParameterSlot & { kind: "parameter" })
  | (ModuleParameterSlot & {
      kind: "collectionParameter";
      valueType: DslArrayValueType;
      optional: boolean;
    })
  | ModuleRecordFieldSourceTarget
  | { kind: "iteration"; statementId: StatementIdentity; statementIndex: number; name: string; valueType?: DslValueType; identity?: DocumentQualifiedSemanticIdentity<StatementIdentity> }
  | { kind: "valueForBinder"; binderId: BindingId; statementId: StatementIdentity; statementIndex: number; name: string; sourceElementType: ScalarType }
  | {
      kind: "moduleLocal";
      statementId: StatementIdentity;
      statementIndex: number;
      identity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
      /** Source carry identity when the lexical declaration is a statement-for
       * carry rather than a const. The target stays on the ordinary Module
       * scalar lowering path and is rematerialized per instance. */
      carryBindingId?: BindingId;
    }
  | { kind: "documentBinding"; bindingId: BindingId; statementId: StatementIdentity; statementIndex: number; identity?: DocumentQualifiedSemanticIdentity<StatementIdentity> }
  | {
      kind: "collectionValue";
      statementId: StatementIdentity;
      statementIndex: number;
      valueType: DslArrayValueType;
      identity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
    }
  | {
      kind: "deferredModuleCollectionExport";
      instanceStatementId: StatementIdentity;
      instanceStatementIndex: number;
      instanceName: string;
      exportName: string;
      exportedStatementId: StatementIdentity;
      exportedStatementIndex: number;
      valueType: DslArrayValueType;
      instanceIdentity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
      exportedIdentity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
      referenceSpan: DslSpan;
      instanceSpan: DslSpan;
      memberSpan: DslSpan;
    }
  | {
      kind: "deferredModuleScalarExport";
      instanceStatementId: StatementIdentity;
      instanceStatementIndex: number;
      instanceName: string;
      exportName: string;
      exportedStatementId: StatementIdentity;
      exportedStatementIndex: number;
      declaredType: ScalarType;
      instanceIdentity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
      exportedIdentity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
      referenceSpan: DslSpan;
      instanceSpan: DslSpan;
      memberSpan: DslSpan;
    };

export type ModuleGeometrySourceTarget =
  | {
      kind:"loopMemberGeometry";
      source:LoopMemberSourceTarget;
      index:ModuleScalarExpressionSemantic|null;
      geometryKind:"point"|"line";
      interfaceType:ModuleGeometryInterfaceType;
      /** Internal immutable operand owned by the actual drawable argument. */
      inlineValueId?:StatementIdentity;
    }
  | ModuleRecordFieldValueSourceTarget
  | {
      kind: "geometryCarry";
      bindingId: BindingId;
      statementId: StatementIdentity;
      statementIndex: number;
      geometryKind: ModuleGeometryInterfaceType;
      pointKey?: string;
      stagePath?: readonly string[];
    }
  | (ModuleParameterSlot & { kind: "parameter"; geometryKind: "point" | "line"; pointKey?: string; stagePath?: readonly string[] })
  | (ModuleParameterSlot & {
      kind: "instanceViewMember";
      exportName: string;
      receiverSpan: DslSpan;
      memberSpan: DslSpan;
      producerDefinitionStatementId: StatementIdentity;
      producerDocumentId?: DocumentId;
      sourceSlot: ModuleSourceExportEntry;
      pointKey?: string;
      stagePath?: readonly string[];
    })
  | {
      /** Immutable geometry binder owned by a geometry collection map. It is
       * resolved once by the Module semantic pass and never re-looked up by
       * name in later lowering/runtime stages. */
      kind: "geometryValueForBinder";
      binderId: BindingId;
      statementId: StatementIdentity;
      statementIndex: number;
      name: string;
      sourceElementType: ModuleGeometryInterfaceType;
      matchSource?: ModuleGeometryReferenceSemantic;
      pointKey?: string;
      stagePath?: readonly string[];
    }
  | {
      kind: "collectionIndex";
      collectionValueId: string;
      /** The lexical carry's physical owner and stable binding, when this
       * index reads an immutable carry rather than an authored array. */
      carrySource?: { bindingId: BindingId; ownerStatementIndex: number; ownerStatementId: StatementIdentity };
      collectionLength: number | null;
      targetSourceOrder: number;
      elementInterfaceType: ModuleGeometryInterfaceType;
      expectedGeometryKind: "point" | "line";
      expectedInterfaceType?: ModuleGeometryInterfaceType;
      index: ModuleScalarExpressionSemantic;
      source: string;
      referenceSpan: DslSpan;
      nameSpan: DslSpan;
      pointKey?: string;
      stagePath?: readonly string[];
    }
  | {
      /** A drawable declaration whose runtime materialization is owned by a
       * statement-for occurrence collection. */
      kind: "forGroupOccurrence";
      statementId: StatementIdentity;
      statementIndex: number;
      category: DslGeometryDeclarationCategory;
      geometryKind: "point" | "line";
      expectedGeometryKind: "point" | "line";
      expectedInterfaceType?: ModuleGeometryInterfaceType;
      index: ModuleScalarExpressionSemantic | null;
      source: string;
      referenceSpan: DslSpan;
      nameSpan: DslSpan;
      occurrenceIndexSpan?: DslSpan;
      occurrenceRange?: DslSpan;
      pointKey?: string;
      stagePath?: readonly string[];
      identity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
    }
  | {
      /** A source-stable projection of one construction argument. The
       * argument's own semantic target is retained rather than replacing it
       * with the consuming geometry declaration. */
      kind: "constructionInput";
      ownerStatementId: StatementIdentity;
      ownerStatementIndex: number;
      ownerElementId?: string;
      argument: string;
      parameterKey: string;
      interfaceType: ModuleGeometryInterfaceType;
      sourceTarget: ModuleGeometrySourceTarget | null;
      coordinate?: ModulePointCoordinateSemantic | null;
    }
  | {
      kind: "sourceGeometry";
      statementId: StatementIdentity;
      statementIndex: number;
      category: DslGeometryDeclarationCategory;
      geometryKind: "point" | "line";
      interfaceType?: ModuleGeometryInterfaceType;
      pointKey?: string;
      stagePath?: readonly string[];
      identity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
    }
  | {
      kind: "geometryValue";
      statementId: StatementIdentity;
      statementIndex: number;
      declaredInterfaceType: ModuleGeometryInterfaceType;
      /** Reference aliases retain their resolved backing target. A pure
       * construction has no drawable/source backing target and carries null. */
      backingTarget: ModuleGeometrySourceTarget | null;
      /** Source-semantic proof carried only to static operand occurrences. */
      directRequiredRecordPathAlias?: true;
      ownerModuleDefinitionStatementId?: StatementIdentity | null;
      ownerModuleDefinitionStatementIndex?: number | null;
      pointKey?: string;
      stagePath?: readonly string[];
      identity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
    }
  | {
      kind: "deferredModuleExport";
      instanceStatementId: StatementIdentity;
      instanceStatementIndex: number;
      instanceName: string;
      exportName: string;
      expectedGeometryKind: "point" | "line";
      expectedInterfaceType?: ModuleGeometryInterfaceType;
      pointKey?: string;
      referenceSpan: DslSpan;
      instanceSpan: DslSpan;
      memberSpan: DslSpan;
      stagePath?: readonly string[];
      instanceIdentity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
      exportedIdentity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
    };

export const unwrapModuleGeometrySourceTarget = (target: ModuleGeometrySourceTarget): {
  target: ModuleGeometrySourceTarget;
  pointKey?: string;
} => {
  let current = target;
  let pointKey = "pointKey" in target ? target.pointKey : undefined;
  for (;;) {
    if (current.kind === "geometryValue") {
      pointKey ??= current.pointKey;
      if (!current.backingTarget) break;
      current = current.backingTarget;
      continue;
    }
    if (current.kind === "constructionInput" && current.sourceTarget) {
      current = current.sourceTarget;
      continue;
    }
    break;
  }
  pointKey ??= "pointKey" in current ? current.pointKey : undefined;
  return { target: current, ...(pointKey ? { pointKey } : {}) };
};

/** The runtime selector is legal only for the authored line/path endpoint
 * in a point-valued collection access. Whole-member requests have no selector. */
export const collectionIndexPointSelector = (
  target:Extract<ModuleGeometrySourceTarget,{kind:"collectionIndex"}>
):{pointKey?:"start"|"end"}|null=>{
  if(target.pointKey===undefined)return {};
  if((target.pointKey!=="start"&&target.pointKey!=="end")||
    target.expectedGeometryKind!=="point"||target.stagePath!==undefined||
    (target.elementInterfaceType!=="line"&&target.elementInterfaceType!=="path"))return null;
  return {pointKey:target.pointKey};
};

/** The declared path remains the owner, but an already-resolved alias
 * endpoint occupies a point slot in scalar builtins. This is not the
 * path-plus-endpoint lane used by lineAngle. */
export const isModuleRecordPathAliasEndpoint = (
  reference: ModuleGeometryReferenceSemantic,
  target: ModuleRecordFieldValueSourceTarget,
  pointKey: string | undefined,
  expected: ModuleGeometryInterfaceType
): boolean =>
  reference.resolution === "resolved" &&
  expected === "point" &&
  (pointKey === "start" || pointKey === "end") &&
  reference.target?.kind === "geometryValue" &&
  reference.target.directRequiredRecordPathAlias === true &&
  reference.target.backingTarget === target &&
  target.record.kind === "recordParameter";

export type ModuleParentSourceTarget = {
  kind: "sourceContainer";
  statementId: StatementIdentity;
  statementIndex: number;
  containerKind: "group" | "conditionalGroup" | "forGroup";
  identity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
};

export type ModuleParentReferenceSemantic = {
  source: string;
  span: DslSpan;
  /** Exact container identifier token, excluding `@`. */
  nameSpan?: DslSpan;
  target: ModuleParentSourceTarget | null;
  resolution: "resolved" | "undefined" | "forward" | "ambiguous" | "invalid";
};

export type ModuleGeometryPropertySourceTarget =
  | ModuleRecordFieldSourceTarget
  | { kind: "instanceViewMemberProperty"; member: Extract<ModuleGeometrySourceTarget, { kind: "instanceViewMember" }>; property: string }
  | {
      /** Source-only owner and the instance-local scalar slot for its authored argument. */
      kind: "constructionInputScalarSlot";
      statementId: StatementIdentity;
      statementIndex: number;
      ownerStatementId: StatementIdentity;
      parameterKey: string;
      authoredSpan: DslSpan;
      identity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
    }
  | {
      kind: "geometryCarry";
      bindingId: BindingId;
      statementId: StatementIdentity;
      statementIndex: number;
      geometryKind: ModuleGeometryInterfaceType;
      property: string;
      pointKey?: string;
    }
  | {
      kind: "geometryValueForBinder";
      binderId: BindingId;
      statementId: StatementIdentity;
      statementIndex: number;
      name: string;
      sourceElementType: ModuleGeometryInterfaceType;
      matchSource?: ModuleGeometryReferenceSemantic;
      property: string;
      pointKey?: string;
      stagePath?: readonly string[];
    }
  | {
      kind: "collectionValueLength";
      /** This receiver belongs to an authored match arm, not a document declaration. */
      sourceLocalMatchBinder?: true;
      statementId: StatementIdentity;
      statementIndex: number;
      valueId: string;
      valueType: DslArrayValueType;
      length: number | null;
      identity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
    }
  | {
      /** A property read on the compiler-selected member of a geometry collection.
       * The source AST index is retained here until the common scalar checker
       * produces the typed index carried by the resolved geometry target. */
      kind: "geometryCollectionIndexProperty";
      /** This receiver belongs to an authored match arm, not a document declaration. */
      sourceLocalMatchBinder?: true;
      collectionValueId: string;
      collectionLength: number | null;
      targetSourceOrder: number;
      elementInterfaceType: ModuleGeometryInterfaceType;
      index: ScalarExpressionAst;
      property: string;
      pointKey?: string;
      stagePath?: readonly string[];
      referenceSpan: DslSpan;
      nameSpan: DslSpan;
      occurrenceRange?: DslSpan;
    }
  | (ModuleParameterSlot & {
      kind: "collectionParameterLength";
      valueType: DslArrayValueType;
      optional: boolean;
    })
  | {
      kind: "deferredModuleCollectionExportLength";
      instanceStatementId: StatementIdentity;
      instanceStatementIndex: number;
      instanceName: string;
      exportName: string;
      exportedStatementId: StatementIdentity;
      exportedStatementIndex: number;
      valueType: DslArrayValueType;
      referenceSpan: DslSpan;
      instanceSpan: DslSpan;
      memberSpan: DslSpan;
      instanceIdentity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
      exportedIdentity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
    }
  | (ModuleParameterSlot & { kind: "parameterProperty"; geometryKind: "point" | "line"; property: string; pointKey?: string })
  | {
      kind: "geometryValueProperty";
      statementId: StatementIdentity;
      statementIndex: number;
      declaredInterfaceType: ModuleGeometryInterfaceType;
      ownerModuleDefinitionStatementId?: StatementIdentity | null;
      ownerModuleDefinitionStatementIndex?: number | null;
      property: string;
      pointKey?: string;
      stagePath?: readonly string[];
      identity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
    }
  | {
      kind: "sourceGeometryProperty";
      statementId: StatementIdentity;
      statementIndex: number;
      category: DslGeometryDeclarationCategory;
      property: string;
      pointKey?: string;
      stagePath?: readonly string[];
      identity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
    }
  | {
      kind: "forGroupOccurrenceProperty";
      numericInputParameterKey?: string;
      statementId: StatementIdentity;
      statementIndex: number;
      category: DslGeometryDeclarationCategory;
      property: string;
      index: ModuleScalarExpressionSemantic | null;
      occurrenceIndexSpan?: DslSpan;
      occurrenceRange?: DslSpan;
      pointKey?: string;
      stagePath?: readonly string[];
      identity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
    }
  | {
      kind: "deferredModuleExportProperty";
      /** Source occurrence of a direct guarded public geometry read. */
      optionalUseStatementIndex?: number;
      instanceStatementId: StatementIdentity;
      instanceStatementIndex: number;
      instanceName: string;
      exportName: string;
      property: string;
      pointKey?: string;
      stagePath?: readonly string[];
      referenceSpan: DslSpan;
      instanceSpan: DslSpan;
      memberSpan: DslSpan;
      instanceIdentity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
      exportedIdentity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
    };

export type ModuleSourceTarget = ModuleScalarSourceTarget | ModuleGeometrySourceTarget | ModuleGeometryPropertySourceTarget;

export type ModuleScalarReference = {
  name: string;
  authoredMember?: true;
  blockedAuthoredMember?: { statementId: string; reason: "private" | "incompatible" };
  /** Exact identifier token, excluding `@`, from the scalar AST. */
  authoredCollectionIndexSpan?: DslSpan;
  /** Exact two-selector operand: a nominal-record array member followed by its array field index. */
  recordFieldCollectionIndexSpan?: DslSpan;
  nameSpan: DslSpan;
  span: DslSpan;
  target: ModuleSourceTarget | null;
  resolution: "resolved" | "undefined" | "forward" | "outerCapture" | "invalid";
  /** Present only for a collection-index base reference. */
  collectionValueId?: string | null;
  collectionLength?: number | null;
  targetSourceOrder?: number | null;
  collectionElementType?: ScalarExpressionType | null;
  /** Present when a whole optional collection is the scrutinee of `match`.
   * The collection keeps its canonical identity in the collection runtime. */
  optionalCollectionMatch?: import("../scalars/typedExpressionAst").ScalarExpressionResolvedOptionalCollectionMatch;
  optionalGeometryMatch?: ModuleGeometryReferenceSemantic;
};

export type ModuleStaticNameReference = {
  callSpan: DslSpan;
  nameSpan: DslSpan;
  value: string;
  target:
    | { kind: "local"; statementId: StatementIdentity }
    | { kind: "parameter"; slot: ModuleParameterSlot }
    | { kind: "public"; family: "scalar" | "geometry"; instanceStatementId: StatementIdentity;
        instanceSpan: DslSpan; exportName: string; exportedStatementId: StatementIdentity;
        exportedIdentity?: DocumentQualifiedSemanticIdentity<StatementIdentity> };
};

/** Compile-only source authority for a loop-member operand. Runtime lowering
 * must retain its selected occurrence and actual frame value, not substitute
 * an ordinary lexical iteration binding read. */
export type LoopMemberSourceTarget = {
  kind: "loopMember";
  templateStatementId: StatementIdentity;
  templateStatementIndex: number;
  moduleDefinitionStatementIndex: number | null;
  binderStatementIndex: number;
  binderOwnerStatementId: StatementIdentity;
  binderId: BindingId;
  binderName: string;
  binderDeclarationSpan: DslSpan;
  valueType: DslNonArrayValueType;
  access: AuthoredLoopMemberAccess;
  /** Typed projection after the selected binder; never changes its identity. */
  projectedType: DslValueType;
  fieldOccurrences: readonly {field:RecordFieldIdentity;span:DslSpan}[];
  /** Compiler-only field projection for an immutable selected whole Record. It has no authored field token. */
  projectedRecordFieldPath?:readonly RecordFieldIdentity[];
  geometryProperty?: string;
  geometryPointKey?: "start"|"end";
};

/** Concrete compiler-owned join of an authored loop member to its materialized
 * template and the lexical iteration frame. No generated row or drawable
 * stage has yet been selected. */
export type LoopMemberRuntimeTarget = {
  readonly templateElementId: string;
  readonly binderOwnerElementId: string;
  /** Innermost actual statement-for which owns the template. */
  readonly templateOwnerElementId:string;
  readonly binderId: BindingId;
  /** Outermost statement-for in the same concrete definition. */
  readonly executionOwnerElementId: string;
};

export type ModuleScalarExpressionSemantic = {
  ast: ScalarExpressionAst;
  staticNames?: readonly ModuleStaticNameReference[];
  authoredReferenceRoles?: true;
  sourceOptionalMatchBindings?:readonly import("../scalars/optionalMatchBinder").AuthoredOptionalMatchBinding[];
  /** Compile-only earlier argument references, keyed by primary use offset. */
  localArgumentOccurrences?: ReadonlyMap<number, ModuleScalarExpressionSemantic>;
  checkedBezierArgument?: import("../scalars/typedExpressionAst").TypedScalarExpression;
  type: ScalarExpressionType | null;
  references: readonly ModuleScalarReference[];
  geometryProperties: readonly ModuleGeometryPropertyReference[];
  loopMemberReferences?: readonly { span: DslSpan; target: LoopMemberSourceTarget }[];
  optionalMembers?: readonly ModuleOptionalMemberReference[];
  geometryBuiltinArguments: readonly ModuleGeometryBuiltinArgumentSemantic[];
};

export type ModuleOptionalMemberReference = {
  span: DslSpan;
  receiverSpan: DslSpan;
  member: string;
  memberSpan: DslSpan;
  authoredOperator?: true;
  receiverType: DslValueType | null;
  memberType: ScalarExpressionType | null;
  target: ModuleGeometryPropertySourceTarget | ModuleRecordFieldSourceTarget | null;
  resolution: ModuleGeometryPropertyReference["resolution"];
};

/** The text consumer can share the existing scalar Record projection when
 * the analyzed receipt proves an authored, direct optional numeric field.
 * Do not admit nested/collection/member-geometry chains via this lane. */
export const directOptionalRecordTextExpression = (expression: ModuleScalarExpressionSemantic): boolean => {
  const members = expression.optionalMembers;
  return !!members?.length && members.every(member => {
    const target = member.target;
    const receiver = member.receiverType;
    if (member.resolution !== "resolved" || !member.authoredOperator || member.memberType?.kind !== "number" ||
        receiver?.kind !== "optional" || receiver.valueType.kind !== "record" ||
        target?.kind !== "recordField" || target.type?.kind !== "number" || target.valueType.kind !== "number" ||
        target.property !== undefined || target.collectionIndex !== undefined || target.collectionFieldPath !== undefined ||
        (target.record.kind !== "recordValue" && target.record.kind !== "recordParameter") ||
        target.record.sourceLocalMatchBinderId !== undefined ||
        receiver.valueType.identity !== target.record.typeIdentity ||
        target.field.recordStatementId !== target.record.typeIdentity) return false;
    const path = target.fieldPath ?? [target.field];
    return path.length === 1 && path[0]?.recordStatementId === target.field.recordStatementId &&
      path[0]?.fieldIndex === target.field.fieldIndex;
  });
};

export type ModuleRecordConstructorFieldSemantic = RecordConstructorFieldSemantic & {
  expression: ModuleScalarExpressionSemantic | null;
  /** Generalized immutable field initializer. `expression` above is retained
   * as the scalar compatibility projection for existing lowering clients. */
  valueExpression?: ModuleRecordFieldValueExpressionSemantic | null;
};

export type ModuleRecordFieldValueExpressionSemantic =
  | { kind: "scalar"; expression: ModuleScalarExpressionSemantic }
  | { kind: "geometry"; expression: ModuleGeometryValueExpressionSemantic | null }
  | { kind: "record"; expression: ModuleRecordValueExpressionSemantic | null }
  | { kind: "collection"; valueType: DslArrayValueType; value: DslArraySemanticValue<GenericArraySourceTarget> | null };

export type ModuleRecordDefaultSemantic = {
  value: ModuleRecordFieldValueExpressionSemantic;
  documentId?: DocumentId;
};

export type ModuleRecordReferenceSemantic = {
  source: string;
  span: DslSpan;
  typeIdentity: RecordTypeIdentity | null;
  target: ModuleRecordSourceTarget | null;
  /** Nominal member projection on the resolved receiver, not a new declaration. */
  fieldProjection?: { receiverSpan: DslSpan; fields: readonly { identity: RecordFieldIdentity; span: DslSpan }[] };
  constructor: {
    name: string;
    nameSpan: DslSpan;
    targetTypeIdentity: RecordTypeIdentity | null;
    fields: readonly ModuleRecordConstructorFieldSemantic[];
  } | null;
  resolution: "resolved" | "undefined" | "forward" | "ambiguous" | "invalid" | "outerCapture";
  valueType?: DslValueType;
};

export type ModuleRecordValueExpressionSemantic =
  | {
      kind: "constructor";
      span: DslSpan;
      constructor: NonNullable<ModuleRecordReferenceSemantic["constructor"]>;
      valueType?: DslValueType;
    }
  | {
      kind: "reference";
      span: DslSpan;
      reference: ModuleRecordReferenceSemantic;
      valueType?: DslValueType;
    }
  | {
      kind: "collectionIndex";
      span: DslSpan;
      reference: ModuleRecordReferenceSemantic;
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
      left: ModuleRecordValueExpressionSemantic | null;
      right: ModuleRecordValueExpressionSemantic | null;
      valueType?: DslValueType;
    }
  | {
      kind: "if";
      span: DslSpan;
      condition: ModuleScalarExpressionSemantic | null;
      thenBranch: ModuleRecordValueExpressionSemantic | null;
      elseBranch: ModuleRecordValueExpressionSemantic | null;
      valueType?: DslValueType;
    }
  | {
      kind: "match";
      span: DslSpan;
      scrutinee: ModuleScalarExpressionSemantic | null;
      optionalRecordMatch?: true;
      recordScrutinee?: ModuleRecordSourceTarget;
      arms: readonly {
        label: string;
        labelSpan: DslSpan;
        choiceMarker?: true;
        binder?: string;
        binderSpan?: DslSpan;
        expression: ModuleRecordValueExpressionSemantic | null;
      }[];
      valueType?: DslValueType;
    };

/** Stable within one authored scalar expression; callers scope the index to its owner. */
export const geometryBuiltinArgumentSiteKey = (name: string, callSpan: DslSpan, index: number) =>
  JSON.stringify([name, callSpan.start, callSpan.end, index]);

export type ModuleGeometryBuiltinArgumentSemantic = {
  builtinName: string;
  /** Exact authored call identity, never a containing call with the same name. */
  callSpan: DslSpan;
  argumentIndex: number;
  span: DslSpan;
  /** Exact authored name of a checked named geometry argument. */
  labelSpan?: DslSpan;
  expectedGeometryType: ModuleGeometryInterfaceType;
  endpointKey?: "start" | "end";
  reference: ModuleGeometryReferenceSemantic;
};

export type ModuleGeometryPropertyReference = {
  authoredModuleMember?: true;
  authoredOrdinaryMember?: true;
  authoredRecordGeometry?: true;
  geometryName: string;
  property: string;
  /** Exact tokens supplied by the scalar tokenizer. `span` includes `@` && the property path. */
  elementNameSpan: DslSpan;
  propertySpan: DslSpan;
  span: DslSpan;
  target: ModuleGeometryPropertySourceTarget | null;
  type: ScalarExpressionType | null;
  resolution: "resolved" | "undefined" | "forward" | "outerCapture" | "invalid" | "deferred";
};

export type ModulePointCoordinateSemantic = {
  kind: "coordinate";
  x: ModuleScalarExpressionSemantic | null;
  y: ModuleScalarExpressionSemantic | null;
};

export type ModuleGeometryReferenceRole =
  | "pointReference"
  | "lineEndpointReference"
  | "lineReference"
  | "lineReferenceList"
  | "coordinatePoint"
  | "derivedPoint";

export type ModuleGeometryReferenceSemantic = {
  source: string;
  span: DslSpan;
  /** Exact base geometry token when the reference has one (excludes @ && point accessor). */
  nameSpan?: DslSpan;
  expectedGeometryKind: "point" | "line";
  role: ModuleGeometryReferenceRole;
  target: ModuleGeometrySourceTarget | null;
  /** A lexical geometry declaration was resolved but rejected by the
   * required type. It is a Source dependency, never an evaluable target. */
  rejectedTypeTarget?: Extract<ModuleGeometrySourceTarget, { kind: "sourceGeometry" }>;
  /** Canonical immutable value type of the referenced declaration, when it is
   * a typed value. Geometry consumers project this to the interface kind. */
  valueType?: DslValueType;
  coordinate: ModulePointCoordinateSemantic | null;
  resolution: "resolved" | "undefined" | "forward" | "outerCapture" | "invalid" | "deferred";
};

export type ModuleGeometryBezierIntermediateSemantic = {
  span: DslSpan;
  point: ModuleGeometryReferenceSemantic;
  angle: ModuleScalarExpressionSemantic | null;
  incomingLength: ModuleScalarExpressionSemantic | null;
  outgoingLength: ModuleScalarExpressionSemantic | null;
};

export type ModuleGeometryPlacementSemantic = {
  kind: "distance" | "ratio";
  value: ModuleScalarExpressionSemantic;
};

export type ModuleGeometryConstructionSemantic =
  | {
      kind: "coordinate";
      span: DslSpan;
      x: ModuleScalarExpressionSemantic | null;
      y: ModuleScalarExpressionSemantic | null;
    }
  | {
      kind: "offsetPoint";
      span: DslSpan;
      from: ModuleGeometryReferenceSemantic;
      dx: ModuleScalarExpressionSemantic | null;
      dy: ModuleScalarExpressionSemantic | null;
    }
  | {
      kind: "polarPoint";
      span: DslSpan;
      from: ModuleGeometryReferenceSemantic;
      angle: ModuleScalarExpressionSemantic | null;
      distance: ModuleScalarExpressionSemantic | null;
    }
  | {
      kind: "between";
      span: DslSpan;
      start: ModuleGeometryReferenceSemantic;
      end: ModuleGeometryReferenceSemantic;
      placement: ModuleGeometryPlacementSemantic;
    }
  | {
      kind: "onLine";
      span: DslSpan;
      from: ModuleGeometryReferenceSemantic;
      line: ModuleGeometryReferenceSemantic;
      endpointKey: "start" | "end";
      placement: ModuleGeometryPlacementSemantic;
    }
  | {
      kind: "intersection";
      span: DslSpan;
      line1: ModuleGeometryReferenceSemantic;
      line2: ModuleGeometryReferenceSemantic;
      index: ModuleScalarExpressionSemantic | null;
      extensions: ModuleScalarExpressionSemantic | null;
    }
  | {
      kind: "commonTangent";
      span: DslSpan;
      first: ModuleGeometryReferenceSemantic;
      second: ModuleGeometryReferenceSemantic;
      tangentKind: ModuleScalarExpressionSemantic | null;
      side: ModuleScalarExpressionSemantic | null;
    }
  | {
      kind: "tangentOffset";
      span: DslSpan;
      line: ModuleGeometryReferenceSemantic;
      base: ModuleGeometryReferenceSemantic;
      angle: ModuleScalarExpressionSemantic | null;
      curveSide: ModuleScalarExpressionSemantic | null;
      distance: ModuleScalarExpressionSemantic | null;
    }
  | {
      kind: "bezierExtremePoint";
      span: DslSpan;
      source: ModuleGeometryReferenceSemantic;
      segmentIndex: ModuleScalarExpressionSemantic | null;
      direction: ModuleScalarExpressionSemantic | null;
    }
  | {
      kind: "bezierBulgePoint";
      span: DslSpan;
      source: ModuleGeometryReferenceSemantic;
      segmentIndex: ModuleScalarExpressionSemantic | null;
    }
  | {
      kind: "segment";
      span: DslSpan;
      start: ModuleGeometryReferenceSemantic;
      end: ModuleGeometryReferenceSemantic;
    }
  | {
      kind: "polarLine";
      span: DslSpan;
      start: ModuleGeometryReferenceSemantic;
      angle: ModuleScalarExpressionSemantic | null;
      length: ModuleScalarExpressionSemantic | null;
    }
  | {
      kind: "arc";
      span: DslSpan;
      center: ModuleGeometryReferenceSemantic;
      radius: ModuleScalarExpressionSemantic | null;
      start: ModuleScalarExpressionSemantic | null;
      end: ModuleScalarExpressionSemantic | null;
      direction: ModuleScalarExpressionSemantic | null;
    }
  | {
      kind: "through";
      span: DslSpan;
      point1: ModuleGeometryReferenceSemantic;
      point2: ModuleGeometryReferenceSemantic;
      point3: ModuleGeometryReferenceSemantic;
      start: ModuleScalarExpressionSemantic | null;
      end: ModuleScalarExpressionSemantic | null;
    }
  | {
      kind: "bezier";
      span: DslSpan;
      start: ModuleGeometryReferenceSemantic;
      end: ModuleGeometryReferenceSemantic;
      startAngle: ModuleScalarExpressionSemantic | null;
      startLength: ModuleScalarExpressionSemantic | null;
      endAngle: ModuleScalarExpressionSemantic | null;
      endLength: ModuleScalarExpressionSemantic | null;
      intermediates: readonly ModuleGeometryBezierIntermediateSemantic[];
    }
  | {
      kind: "polyline";
      span: DslSpan;
      points: readonly ModuleGeometryReferenceSemantic[];
      collection: Extract<ModuleArgumentSemantic, { kind: "collection" }> | null;
      closed: ModuleScalarExpressionSemantic | null;
    }
  | {
      kind: "offsetPath";
      span: DslSpan;
      sources: readonly ModuleGeometryReferenceSemantic[];
      collection: Extract<ModuleArgumentSemantic, { kind: "collection" }> | null;
      distance: ModuleScalarExpressionSemantic | null;
      side: ModuleScalarExpressionSemantic | null;
      closed: ModuleScalarExpressionSemantic | null;
      suppressTrimWarnings: ModuleScalarExpressionSemantic | null;
    }
  | {
      kind: "extractInterval";
      span: DslSpan;
      source: ModuleGeometryReferenceSemantic;
      left: "start" | "end" | ModuleGeometryReferenceSemantic;
      right: "start" | "end" | ModuleGeometryReferenceSemantic;
    }
  | {
      kind: "joinedPath";
      span: DslSpan;
      paths: readonly ModuleGeometryReferenceSemantic[];
      collection: Extract<ModuleArgumentSemantic, { kind: "collection" }> | null;
      closed: ModuleScalarExpressionSemantic | null;
    }
  | {
      kind: "transformCopy";
      span: DslSpan;
      startPoint: ModuleGeometryReferenceSemantic;
      endPoint: ModuleGeometryReferenceSemantic | null;
      scale: ModuleScalarExpressionSemantic | null;
      angleDeg: ModuleScalarExpressionSemantic | null;
      mirrorX: ModuleScalarExpressionSemantic | null;
      source: ModuleGeometryReferenceSemantic;
    }
  | {
      kind: "mirrorCopy";
      span: DslSpan;
      axis1: ModuleGeometryReferenceSemantic;
      axis2: ModuleGeometryReferenceSemantic;
      baseLines: readonly ModuleGeometryReferenceSemantic[];
    };

/** A geometry-valued expression keeps scalar control-flow structure while
 * leaving geometry leaves in the existing reference/construction semantic
 * owners. It is intentionally not a TypedScalarExpression. */
export type ModuleGeometryValueExpressionSemantic =
  | {
      kind: "reference";
      span: DslSpan;
      reference: ModuleGeometryReferenceSemantic;
      valueType?: DslValueType;
    }
  | {
      kind: "construction";
      span: DslSpan;
      construction: ModuleGeometryConstructionSemantic;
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
      left: ModuleGeometryValueExpressionSemantic;
      right: ModuleGeometryValueExpressionSemantic;
      valueType?: DslValueType;
    }
  | {
      kind: "if";
      span: DslSpan;
      condition: ModuleScalarExpressionSemantic | null;
      thenBranch: ModuleGeometryValueExpressionSemantic | null;
      elseBranch: ModuleGeometryValueExpressionSemantic | null;
      valueType?: DslValueType;
    }
  | {
      kind: "match";
      span: DslSpan;
      scrutinee: ModuleScalarExpressionSemantic | null;
      geometryScrutinee?: ModuleGeometryReferenceSemantic;
      arms: readonly {
        label: string;
        labelSpan: DslSpan;
        binder?: string;
        binderSpan?: DslSpan;
        expression: ModuleGeometryValueExpressionSemantic | null;
      }[];
      valueType?: DslValueType;
    };

export type ModuleGeometryValueSemantic = {
  statementId: StatementIdentity;
  statementIndex: number;
  identity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
  name: string;
  /** Bare static path alias of one required field of a required Record parameter. */
  directRequiredRecordPathAlias?: true;
  /** Compiler-owned conditional export reuses the actual materialized guard. */
  conditionalExportGuard?: ConditionalPointExportReceipt;
  /** Compiler-owned argument occurrence; not an authored or exported name. */
  inlinePointOffset?: true;
  inlineLoopMemberOperand?:true;
  /** A typed, non-drawable coordinate supplied as a collection member. */
  inlineCollectionCoordinate?: true;
  /** Local scalar match bindings captured by a selected collection member. */
  inlineCollectionCapturedBindings?: readonly string[];
  inlineCollectionConditionalMember?: true;
  /** A compiler-owned optional expression read by a match, never a drawable. */
  inlineMatchScrutinee?: true;
  inlineMatchCapturedBindings?:readonly string[];
  inlineMatchCaptureGeometryOwner?: string;
  declaredInterfaceType: ModuleGeometryInterfaceType;
  /** Full canonical declaration type, including the optional wrapper. */
  declaredValueType?: DslValueType;
  ownerModuleDefinitionStatementId: StatementIdentity | null;
  ownerModuleDefinitionStatementIndex: number | null;
  exported: boolean;
  initializer: ModuleGeometryReferenceSemantic | null;
  construction: ModuleGeometryConstructionSemantic | null;
  valueExpression: ModuleGeometryValueExpressionSemantic | null;
  backingTarget: ModuleGeometrySourceTarget | null;
};

/** Compiler-owned inline geometry operands are not declarations. */
export const isInlineGeometryOperand = (value: ModuleGeometryValueSemantic | null | undefined): boolean =>
  Boolean(value?.inlinePointOffset || value?.inlineLoopMemberOperand || value?.inlineCollectionCoordinate || value?.inlineMatchScrutinee);

export const inlineCollectionCoordinateValueId = (statementId: StatementIdentity, start: number): StatementIdentity =>
  `${statementId}:inline-collection-coordinate:${start}`;

export type ResolvedModuleParameter = {
  definitionStatementId: StatementIdentity;
  parameterIndex: number;
  definitionIdentity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
  name: string;
  type: DslModuleParameterType | null;
  valueType: DslValueType | null;
  instanceViewType?: {
    definitionStatementId: StatementIdentity;
    definitionIdentity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
  };
  recordTypeIdentity: RecordTypeIdentity | null;
  optional: boolean;
  required: boolean;
  defaultValue: string | null;
  defaultSpan: DslSpan | null;
  defaultExpression: ModuleScalarExpressionSemantic | null;
};

export type ModuleArgumentSemantic =
  | {
      /** Compiler-only binding. Only requested member aliases enter evaluation. */
      kind: "instanceView";
      instanceStatementId: StatementIdentity;
      instanceStatementIndex: number;
      instanceIdentity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
    }
  | { kind: "scalar"; expression: ModuleScalarExpressionSemantic }
  | { kind: "geometry"; reference: ModuleGeometryReferenceSemantic }
  | { kind: "record"; reference: ModuleRecordReferenceSemantic }
  | { kind: "none"; span: DslSpan; valueType: DslValueType }
  | {
      kind: "collection";
      source: string;
      span: DslSpan;
      targetValueId: string;
      valueType: DslArrayValueType;
    }
  | {
      kind: "collectionLiteral";
      source: string;
      span: DslSpan;
      valueType: DslArrayValueType;
      value: DslArrayLiteralValue<GenericArraySourceTarget>;
    };

/** One entry per callee parameter, already in parameter source order. */
export type ResolvedModuleParameterBinding = {
  parameterIndex: number;
  parameterName: string;
  parameterType: DslModuleParameterType | null;
  parameterValueType: DslValueType | null;
  argumentIndex: number | null;
  argumentLabel: string | null;
  argumentSpan: DslSpan | null;
  usesDefault: boolean;
  /** Binding lifecycle only; optionality is carried by `parameterValueType`. */
  state: "supplied" | "omitted" | "defaulted";
  value: ModuleArgumentSemantic | null;
  /** Source-only resolved named geometry members of an existing geometry
   * literal argument; the runtime uses its unchanged argument carrier. */
  sourceGeometryCollectionReferences?: readonly ModuleGeometryReferenceSemantic[];
};

type ResolvedModuleExportBase = {
  ownerModuleDefinitionStatementId: StatementIdentity;
  sourceSlot?: ModuleSourceExportEntry;
  exportedStatementId: StatementIdentity;
  exportedStatementIndex: number;
  sourceOrder: number;
  name: string;
  ownerModuleDefinitionIdentity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
  exportedIdentity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
};

export type ResolvedModuleGeometryExport = ResolvedModuleExportBase & {
  kind: "geometry";
  category: DslGeometryDeclarationCategory | null;
  interfaceType: ModuleGeometryInterfaceType;
  /** Public value type including the optional wrapper of a conditional point slot. */
  declaredValueType?: DslValueType;
  backingTarget?: ModuleGeometrySourceTarget;
};

export type ResolvedModuleScalarExport = ResolvedModuleExportBase & {
  kind: "scalar";
  declaredType: ScalarType;
  bindingKind: "const";
};

export type ResolvedModuleRecordExport = ResolvedModuleExportBase & {
  kind: "record";
  valueType?: DslValueType;
  typeIdentity: RecordTypeIdentity;
  definition: RecordDefinitionSemantic;
  backingTarget: ModuleRecordSourceTarget;
};

export type ResolvedModuleCollectionExport = ResolvedModuleExportBase & {
  kind: "collection";
  valueType: DslArrayValueType;
  declaredValueType?: DslValueType;
};

export type ResolvedModuleExport = ResolvedModuleGeometryExport | ResolvedModuleScalarExport | ResolvedModuleRecordExport | ResolvedModuleCollectionExport;

export type ModuleRecordValueSemantic = {
  /** Lexical binders captured by an authored inline collection constructor. */
  collectionCapturedBindingIds?: readonly string[];
  value: RecordValueSemantic;
  identity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
  target: ModuleRecordSourceTarget | null;
  fields: readonly ModuleRecordConstructorFieldSemantic[];
  valueExpression: ModuleRecordValueExpressionSemantic | null;
  /** Scalar projections retain their complete nominal path; direct fields
   * also carry their authored constructor value for editing. */
  fieldExpressions: readonly {
    field: RecordFieldIdentity;
    fieldPath?: readonly RecordFieldIdentity[];
    expression: ModuleScalarExpressionSemantic | null;
    valueExpression?: ModuleRecordFieldValueExpressionSemantic | null;
  }[];
  declaredValueType?: DslValueType;
};

export type ModuleScalarExpressionSite = {
  parameterKey: string | null;
  span: DslSpan;
  expression: ModuleScalarExpressionSemantic;
};

export type ModuleTextTemplateHoleSite = {
  span: DslSpan;
  publicReferenceName?: true;
  /** An ordinary root-owned nominal field read from an indexed record collection. */
  indexedRecordField?: true;
  contentSpan: DslSpan;
  expression: ModuleScalarExpressionSemantic;
};

export type ModuleGeometryReferenceSite = {
  /** Lowering link with no authored reference token (e.g. a part's own value). */
  runtimeOnly?: boolean;
  parameterKey: string | null;
  span: DslSpan;
  reference: ModuleGeometryReferenceSemantic;
};

export type ModuleParentReferenceSite = {
  parameterKey: "parent";
  span: DslSpan;
  reference: ModuleParentReferenceSemantic;
};

/** Resolved source references attached to one statement in a module body. */
export type ModuleBodyStatementSemantic = {
  statementId: StatementIdentity;
  statementIndex: number;
  identity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
  statementKind: DslStatement["kind"];
  scalarExpressions: readonly ModuleScalarExpressionSite[];
  geometryReferences: readonly ModuleGeometryReferenceSite[];
  textTemplateHoles: readonly ModuleTextTemplateHoleSite[];
  scalarTarget: ModuleScalarSourceTarget | null;
};

/** Typed scalar portion of one immutable carry owned by a Module-local
 * statement-for. Geometry carries keep their existing geometry semantic
 * owners; this record only supplies the scalar runtime plan and binding
 * identity. */
export type ModuleImmutableCarrySemantic = {
  bindingId: BindingId;
  statementId: StatementIdentity;
  statementIndex: number;
  carryIndex: number;
  name: string;
  /** Scalar carries use the ordinary scalar expression lowering path. */
  type: ScalarExpressionType | null;
  valueType: DslValueType;
  initializer?: ModuleScalarExpressionSemantic;
  next?: ModuleScalarExpressionSemantic;
  /** Geometry carries reuse the existing Module geometry reference/runtime path. */
  geometryInitializer?: ModuleGeometryReferenceSemantic;
  geometryNext?: ModuleGeometryReferenceSemantic;
  geometryNextExpression?: ModuleGeometryValueExpressionSemantic;
  nextStatementIndex: number;
};

/** Exact authored scalar-collection carry operands, resolved in their own
 * defining document before any Module instance is materialized. */
export type ModuleScalarCollectionCarrySemantic = {
  bindingId: BindingId;
  ownerStatementId: StatementIdentity;
  ownerStatementIndex: number;
  carryName: string;
  declaredType: DslArrayValueType;
  nextSourceOrder: number;
  collectionValueId: string;
  initializerValueId: string;
  nextValueId: string;
  initializer: import("./geometryArraySemanticAnalysis").GenericArrayValueSemantic;
  next: import("./geometryArraySemanticAnalysis").GenericArrayValueSemantic;
};

export type ResolvedModuleCallee = {
  definitionStatementId: StatementIdentity;
  definitionStatementIndex: number;
  name: string;
  /** Original defining Module identity; re-exports keep this identity. */
  definitionIdentity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
  definitionDocumentId?: DocumentId;
  definitionLocation?: DocumentQualifiedSourceLocation;
  /** Exact defining-document semantic object for graph-backed callers. */
  definition?: ModuleDefinitionSemantic;
  /** Raw documentation transported with the resolved defining Module entry. */
  documentation?: ModuleDocumentationMetadata;
};

export type ExternalModuleSemanticTarget = {
  identity: DocumentQualifiedSemanticIdentity<StatementIdentity>;
  declaration: DocumentQualifiedSourceLocation;
  definitionStatementId: StatementIdentity;
  definitionStatementIndex: number;
  name: string;
  parameters: readonly ResolvedModuleParameter[];
  /** Exact defining-document semantic object; never a cloned source model. */
  definition?: ModuleDefinitionSemantic;
  /** Raw documentation transported through the public API entry. */
  documentation?: ModuleDocumentationMetadata;
};

/** The source slot is distinct from the declaration whose value it exposes.
 * Neither identity is the instance-specific runtime identity. */
export type ConditionalPointExportReceipt = {
  guardStatementId: StatementIdentity;
  guardStatementIndex: number;
  branch: "then";
};

export type ModuleSourceExportEntry = DslModuleExportEntry & {
  blockStatementId: StatementIdentity;
  blockStatementIndex: number;
  entryIndex: number;
  declarationStatementIds: readonly StatementIdentity[];
  targetStatementId: StatementIdentity;
  targetStatementIndex: number;
  /** Branch authority for the exact authored Group/point path in this slot. */
  conditionalPoint?: ConditionalPointExportReceipt;
  /** Required own input bound directly to this public slot; the actual
   * typed parameter binding remains the sole value authority. */
  directParameter?: ModuleParameterSlot;
  /** Canonical ordinary read at the RHS, not the public slot identity. */
  geometryOperand?: ModuleGeometryReferenceSemantic;
};

/** Identity of the compiler-owned immutable value behind a conditional
 * public slot. The owning document qualifies this local slot identity. */
export const conditionalPointExportValueId = (slot: Pick<ModuleSourceExportEntry, "blockStatementId" | "entryIndex">): StatementIdentity =>
  `module-export-optional:${JSON.stringify([slot.blockStatementId, slot.entryIndex])}`;

export type ModuleDefinitionSemantic = {
  statementId: StatementIdentity;
  statementIndex: number;
  name: string;
  documentId?: DocumentId;
  identity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
  declaration?: DocumentQualifiedSourceLocation;
  /** Scope containing the module definition statement itself. */
  declarationScopeId: ScopeId;
  /** Synthetic lexical scope containing the module body && its parameters. */
  bodyScopeId: ScopeId;
  /** @deprecated Use declarationScopeId/bodyScopeId explicitly. */
  scopeId: ScopeId;
  parameters: readonly ResolvedModuleParameter[];
  localScalars: readonly {
    statementId: StatementIdentity;
    statementIndex: number;
    identity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
    name: string;
    type: ScalarExpressionType | null;
    bindingKind: "const";
    initializer: ModuleScalarExpressionSemantic | null;
  }[];
  /** Compiler-private slots; not members of the Module source namespace. */
  numericConstructionInputs?: readonly {
    statementId: StatementIdentity;
    statementIndex: number;
    ownerStatementId: StatementIdentity;
    parameterKey: string;
    generated: boolean;
    name: string;
    identity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
    type: { kind: "number" };
    bindingKind: "const";
    initializer: ModuleScalarExpressionSemantic;
  }[];
  /** Scalar/choice value-for bodies are Module-owned semantic expressions;
   * their binder target is rematerialized per runtime instance. */
  mappedScalarCollectionBodies: readonly {
    statementId: StatementIdentity;
    statementIndex: number;
    binderId: BindingId;
    sourceElementType: ScalarType;
    resultElementType: ScalarType;
    rangeBounds?: { min: ModuleScalarExpressionSemantic; max: ModuleScalarExpressionSemantic; step: ModuleScalarExpressionSemantic };
    body: ModuleScalarExpressionSemantic;
  }[];
  /** Nominal-record collection maps lower each result field through the
   * established scalar expression/runtime boundary. */
  mappedRecordCollectionBodies?: readonly {
    statementId: StatementIdentity;
    statementIndex: number;
    binderId: BindingId;
    sourceTypeIdentity: RecordTypeIdentity;
    resultTypeIdentity: RecordTypeIdentity;
    /** Whole mapped record expression retained so collection-valued result
     * fields can reuse the canonical record-field-contents runtime graph. */
    expression: ModuleRecordValueExpressionSemantic;
    binderFields: readonly {
      field: RecordFieldIdentity;
      fieldName: string;
      type: ScalarExpressionType;
      fieldPath?: readonly RecordFieldIdentity[];
    }[];
    fields: readonly {
      field: RecordFieldIdentity;
      fieldName: string;
      type: ScalarExpressionType;
      body: ModuleScalarExpressionSemantic;
      fieldPath?: readonly RecordFieldIdentity[];
    }[];
  }[];
  /** Geometry-valued value-for bodies use the existing geometry-value semantic
   * expression owner and are rematerialized per Module instance. */
  mappedGeometryCollectionBodies?: readonly {
    statementId: StatementIdentity;
    statementIndex: number;
    binderId: BindingId;
    sourceElementType: ModuleGeometryInterfaceType | "number";
    rangeBounds?: { min: ModuleScalarExpressionSemantic; max: ModuleScalarExpressionSemantic; step: ModuleScalarExpressionSemantic };
    resultElementType: ModuleGeometryInterfaceType;
    body: ModuleGeometryValueExpressionSemantic;
  }[];
  localGeometryValues: readonly ModuleGeometryValueSemantic[];
  recordValues: readonly ModuleRecordValueSemantic[];
  immutableCarries?: readonly ModuleImmutableCarrySemantic[];
  scalarCollectionCarries?: readonly ModuleScalarCollectionCarrySemantic[];
  bodyStatements: readonly ModuleBodyStatementSemantic[];
  exports: readonly ResolvedModuleExport[];
  sourceExportEntries?: readonly ModuleSourceExportEntry[];
  bodyStatementIds: readonly StatementIdentity[];
};

export type ModuleInstanceSemantic = {
  statementId: StatementIdentity;
  statementIndex: number;
  name: string;
  documentId?: DocumentId;
  identity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
  location?: DocumentQualifiedSourceLocation;
  callerModuleDefinitionStatementId: StatementIdentity | null;
  callerModuleDefinitionIdentity?: DocumentQualifiedSemanticIdentity<StatementIdentity> | null;
  callee: ResolvedModuleCallee | null;
  /** Final checked external callee; the local import is not the defining identity. */
  authoredCalleeImport?: {
    statementId: string;
    statementIndex: number;
    memberName: string;
    span: DslSpan;
  };
  calleeResolution: "resolved" | "undefined" | "forward" | "notModule" | "ambiguous";
  parameterBindings: readonly ResolvedModuleParameterBinding[];
};

export type ModuleCallEdge = {
  callerModuleDefinitionStatementId: StatementIdentity;
  calleeModuleDefinitionStatementId: StatementIdentity;
  instanceStatementId: StatementIdentity;
  callerIdentity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
  calleeIdentity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
  instanceIdentity?: DocumentQualifiedSemanticIdentity<StatementIdentity>;
};

/** Source-owned paint site. Materialization must still join its owner and
 * the proven read to the same concrete runtime scope. */
export type ModuleStylePaintSite = {
  ownerStatementId: StatementIdentity;
  ownerDefinitionStatementId?: StatementIdentity;
  statementIndex: number;
  key: "color" | "fill";
  expression: ModuleScalarExpressionSemantic;
  fallback?: NonNullable<import("./dslModifierAuthoring").ModifierStylePaintRead["fallback"]>;
};

export type ModuleSemanticAnalysis = {
  stagedRootScalarReferenceRoles?: true;
  documentId?: DocumentId;
  source?: DocumentSourceIdentity;
  definitions: readonly ModuleDefinitionSemantic[];
  instances: readonly ModuleInstanceSemantic[];
  definitionsByStatementId: ReadonlyMap<StatementIdentity, ModuleDefinitionSemantic>;
  instancesByStatementId: ReadonlyMap<StatementIdentity, ModuleInstanceSemantic>;
  /** Exact authored scalar-expression occurrences in root value-for bodies. */
  rootMappedScalarCollectionBodies?: ReadonlyMap<string, ModuleDefinitionSemantic["mappedScalarCollectionBodies"][number]>;
  /** Root-document and Module-owned nominal-record collection maps. */
  mappedRecordCollectionBodies: readonly NonNullable<ModuleDefinitionSemantic["mappedRecordCollectionBodies"]>[number][];
  callEdges: readonly ModuleCallEdge[];
  /** Source-only qualified scalar references in root typed declarations. */
  rootScalarExpressionsByStatementId: ReadonlyMap<StatementIdentity, ModuleScalarExpressionSite>;
  /** Authored scalar sites without their own declaration identity (e.g. next). */
  rootNonDeclarationScalarExpressionsByStatementIndex?: ReadonlyMap<number, ModuleScalarExpressionSite>;
  /** Each authored scalar carry initializer is a separate exact slot on its loop head. */
  rootCarryInitializerScalarExpressionsByStatementIndex?:ReadonlyMap<number,readonly ModuleScalarExpressionSite[]>;
  /** Authored numeric input sites selected by the same-Module scalar resolver. */
  numericConstructionInputSites?: readonly import("./dslConstructionInputMetadata").NumericConstructionInputSourceSite[];
  /** Source-only numeric scalar expressions in root geometry inputs. */
  rootElementScalarExpressionsByStatementId: ReadonlyMap<StatementIdentity, readonly ModuleScalarExpressionSite[]>;
  /** Exact unresolved authored numeric/scalar references normally delegated to
   * the binding compiler. A withheld authoring owner has no runtime binding
   * to report these errors; its Source diagnosis must remain independent. */
  rootScalarSourceReferenceDiagnostics?: ReadonlyMap<StatementIdentity, readonly DslDiagnostic[]>;
  /** Source-only syntax/type errors with complete authored operand evidence.
   * Read only when execution-owned diagnostic lowering is unavailable. */
  rootScalarSourceCheckedDiagnostics?: ReadonlyMap<StatementIdentity, readonly DslDiagnostic[]>;
  stylePaintSites?: readonly ModuleStylePaintSite[];
  /** Checked authored root label holes; not const initializers or numeric properties. */
  rootOptionalTextHolesByStatementId?: ReadonlyMap<StatementIdentity, readonly ModuleTextTemplateHoleSite[]>;
  /** Source-only qualified geometry references in the root document. */
  rootGeometryReferencesByStatementId: ReadonlyMap<StatementIdentity, readonly ModuleGeometryReferenceSite[]>;
  /** Source-only nominal-record values, including projected control flow. */
  rootRecordValuesByStatementId: ReadonlyMap<StatementIdentity, ModuleRecordValueSemantic>;
  /** Lint-only evidence from checked authored constructors. */
  authoredRecordImports?: readonly import("./recordSemanticAnalysis").AuthoredRecordImportUse[];
  recordDefaults?: ReadonlyMap<BindingId, ModuleRecordDefaultSemantic>;
  /** Source-only immutable single-geometry values, including Module locals. */
  geometryValues: readonly ModuleGeometryValueSemantic[];
  /** Pure construction leaves used by immutable geometry-carry next plans.
   * Kept separate from source declarations so they never become ordinary
   * eager geometry-value program entries. */
  geometryCarryOperandValues?: readonly ModuleGeometryValueSemantic[];
  geometryValuesByStatementId: ReadonlyMap<StatementIdentity, ModuleGeometryValueSemantic>;
  /** Existing checked whole-call syntax, for an authored immutable geometry declaration. */
  authoredGeometryConstructionByStatementId?: ReadonlyMap<StatementIdentity, string>;
  geometryValuesByStatementIndex: ReadonlyMap<number, ModuleGeometryValueSemantic>;
  /** Source-only parent container references in the root document. */
  rootParentReferencesByStatementId: ReadonlyMap<StatementIdentity, ModuleParentReferenceSite>;
  diagnostics: readonly DslDiagnostic[];
  /** Multi-document lookup maps use JSON identity keys, not local names. */
  definitionsByQualifiedIdentity?: ReadonlyMap<string, ModuleDefinitionSemantic>;
  instancesByQualifiedIdentity?: ReadonlyMap<string, ModuleInstanceSemantic>;
};

export type ModuleSemanticAnalysisInput = {
  stagedRootScalarReferenceRoles?: true;
  statements: readonly DslStatement[];
  stableStatementIdByIndex: ReadonlyMap<number, StatementIdentity>;
  sourceNamespace: import("./sourceLexicalNamespaceIndex").SourceLexicalNamespaceIndex;
  spans: import("./dslDiagnosticSpan").DiagnosticSpanContext;
  logicalTextByStatementIndex?: ReadonlyMap<number, string>;
  documentScalarBindings?: ReadonlyMap<number, { bindingId: BindingId; statementId: StatementIdentity }>;
  /** Geometry-valued carry operand construction and indexed/qualified reference leaves discovered by the root
   * compiler. They reuse this semantic pass's construction and reference
   * resolution without becoming declarations in the source namespace. */
  geometryCarryOperandConstructions?: readonly {
    statementId: StatementIdentity;
    statementIndex: number;
    span: DslSpan;
    expectedInterfaceType: ModuleGeometryInterfaceType;
  }[];
  /** Bridges scalar references inside carry operand geometry constructions to
   * the document scalar compiler's canonical bindings. */
  resolveGeometryCarryOperandScalar?: (input: {
    statementIndex: number;
    name: string;
    span: DslSpan;
  }) => ModuleScalarReferenceResolution | null;
  /** Exact owner used for document-qualified semantic identities. */
  documentId?: DocumentId;
  source?: DocumentSourceIdentity;
  /** Existing graph-backed external namespace member resolver. */
  externalNamespaceResolver?: SourceLexicalExternalNamespaceResolver;
  /** Resolves an external public Module entry to its defining semantic data. */
  externalModuleResolver?: (member: SourceLexicalExternalNamespaceMember) => ExternalModuleSemanticTarget | null;
  /** Nested exported record fields retain their defining document's catalog. */
  externalRecordDefinitionResolver?: (documentId: DocumentId, identity: RecordTypeIdentity) => RecordDefinitionSemantic | undefined;
  externalRecordDefaultResolver?: (key: BindingId) => ModuleRecordDefaultSemantic | undefined;
  /** Construction metadata is compiler-owned. The semantic pass asks this
   * narrow adapter for the source argument and its canonical runtime key; it
   * never reparses a declaration to discover the construction interface. */
  resolveConstructionInput?: (input: {
    readonly ownerStatementIndex: number;
    readonly argument: string;
  }) => {
    readonly kind: "unknown" | "unsupported" | "supported";
    readonly parameterKey?: string;
    readonly interfaceType?: ModuleGeometryInterfaceType;
    readonly allowCoordinate?: boolean;
    readonly source?: string;
    readonly sourceSpan?: DslSpan;
    readonly ownerElementId?: string;
  };
  /** Compiler-owned transformation-stage symbol resolution shared by root
   * geometry values and scalar/property lowering. */
  resolveGeometryStageSelection?: (input: {
    readonly statementId: StatementIdentity;
    readonly useStatementIndex: number;
    readonly members: readonly string[];
  }) => import("./transformationRecipes").TransformationStageSelection;
  /** Additional carry collection expressions whose shape was resolved by
   * the shared collection owner and whose scalar condition/scrutinee must
   * pass through this Module scalar semantic boundary. */
  additionalCollectionControlFlowValues?: readonly {
    readonly valueId: StatementIdentity;
    readonly statementIndex: number;
    readonly ownerModuleDefinitionStatementIndex: number | null;
    readonly source: string;
    readonly value: DslArraySemanticValue<GenericArraySourceTarget>;
  }[];
};

export const moduleSemanticIdentityKey = (
  identity: DocumentQualifiedSemanticIdentity<StatementIdentity>
) => JSON.stringify([identity.documentId, identity.localIdentity]);


// The root authored scalar site census includes declaration and non-declaration
// consumers. Runtime projection must not depend on a second drawing reading
// the same field as a carry's next expression.
export const rootAuthoredScalarExpressionSites = (analysis: ModuleSemanticAnalysis) => [
  ...analysis.rootScalarExpressionsByStatementId.values(),
  ...analysis.rootNonDeclarationScalarExpressionsByStatementIndex?.values() ?? [],
  ...[...analysis.rootCarryInitializerScalarExpressionsByStatementIndex?.values()??[]].flat()
];
