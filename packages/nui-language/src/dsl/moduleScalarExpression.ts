import type { ModuleStaticNameReference } from "./moduleSemanticTypes";
import { parseCallLocalArgumentExpression } from "../scalars/callLocalArgumentReferences";
import type { DslSpan } from "./dslTypes";
import { projectDeferredBuiltinLoopOperands, projectAuthoredBuiltinOperand, projectAuthoredLoopMember, type AuthoredLoopMemberAccess, projectAuthoredConstructionInput, projectAuthoredCollectionIndex, projectAuthoredPublicCollectionIndex, projectAuthoredRecordFieldCollectionIndex, projectAuthoredIndexedGeometryProperty, projectAuthoredGuardedScalarAccess, type ScalarExpressionAst } from "../scalars/expressionAst";
import { parseScalarExpression } from "../scalars/expressionParser";
import { typecheckScalarExpression } from "../scalars/expressionTypecheck";
import { getBuiltinFunctionDefinition, type BuiltinFunctionName } from "../scalars/builtinFunctions";
import { authoredOptionalMatchBindings, optionalMatchBinderId } from "../scalars/optionalMatchBinder";
import type {
  ScalarExpressionResolvedGeometryProperty,
  ScalarExpressionResolvedGeometryTarget,
  ScalarExpressionResolvedReference,
  ScalarExpressionResolvedCollectionIndex,
  ScalarExpressionResolvedOptionalMember,
  ScalarExpressionResolvedOptionalCollectionMatch,
  ScalarExpressionLocalBinding, TypedScalarExpression
} from "../scalars/typedExpressionAst";
import type { ScalarExpressionType, ScalarType } from "../scalars/types";
import type { DslDiagnosticPresentation } from "./dslTypes";
import { isModuleGeometryInterfaceAssignable, type ModuleGeometryInterfaceType } from "./moduleGeometryInterfaces";
import type {
  ModuleGeometryBuiltinArgumentSemantic,
  ModuleGeometryPropertyReference,
  ModuleGeometryPropertySourceTarget,
  ModuleGeometryReferenceSemantic,
  ModuleRecordFieldSourceTarget,
  ModuleScalarExpressionSemantic,
  ModuleOptionalMemberReference,
  ModuleScalarReference,
  ModuleSourceTarget
} from "./moduleSemanticTypes";
import { isModuleRecordPathAliasEndpoint, unwrapModuleGeometrySourceTarget } from "./moduleSemanticTypes";
import { isDslGeometryValueType, isDslOptionalValueType, scalarTypeOfDslValueType, scalarExpressionTypeOfDslValueType, type DslArrayValueType } from "./dslValueTypes";

export type ModuleGeometryPropertyReferenceInput = {
  elementName: string;
  property: string;
  elementNameSpan: DslSpan;
  propertySpan: DslSpan;
  span: DslSpan;
  occurrenceIndex?: ScalarExpressionAst;
  occurrenceIndexSpan?: DslSpan;
  occurrenceRange?: DslSpan;
  authoredIndexed?: true;
  authoredStyle?: true;
  authoredCollectionMember?: Extract<ScalarExpressionAst, { kind: "geometryProperty" }>["authoredCollectionMember"];
  /** Optional chaining may traverse the one general optional wrapper while
   * ordinary `.` access remains non-unwrapping. */
  allowOptionalTraversal?: boolean;
  collectionMatchBinders?: readonly ModuleCollectionMatchBinder[];
  scalarMatchBinders?: readonly ModuleScalarMatchBinder[];
};

type AuthoredCollectionMember = NonNullable<Extract<ScalarExpressionAst, { kind: "collectionIndex" }>["authoredMember"]>;

type ResolveAuthoredScalarMember = (
  receiver: Extract<ScalarExpressionAst, { kind: "reference" }>,
  member: { name: string; nameRange: DslSpan },
  span: DslSpan
) => ModuleScalarReferenceResolution | null;

type ResolveAuthoredModuleGeometryProperty = (
  access: Extract<ScalarExpressionAst, { kind: "referenceAccess" }>,
  scalarMatchBinders: readonly ModuleScalarMatchBinder[],
  collectionField?: boolean
) => {
  node: Extract<ScalarExpressionAst, { kind: "geometryProperty" }>;
  resolution: ModuleGeometryPropertyReferenceResolution;
} | null;

export type ModuleOptionalMemberReferenceInput = {
  member: string;
  receiver: ScalarExpressionAst;
  span: DslSpan;
  receiverSpan: DslSpan;
  memberSpan: DslSpan;
  authoredOperator?: Pick<NonNullable<ReturnType<typeof projectAuthoredGuardedScalarAccess>>, "role" | "endpoint" | "recordGeometry" | "requiredMemberTail"> & { span: DslSpan };
};

export type ModuleScalarLocalDiagnostic = {
  code: string;
  span: DslSpan;
  message: string;
  presentation?: DslDiagnosticPresentation;
  expectedType?: ScalarType;
  actualType?: ScalarType;
  /** Resolver proved the authored owner before rejecting this use. */
  authoredSourceProof?: true;
};

export type ModuleScalarReferenceResolution = {
  target: ModuleSourceTarget | null;
  type: ScalarExpressionType | null;
  resolution: ModuleScalarReference["resolution"];
  blockedAuthoredMember?: ModuleScalarReference["blockedAuthoredMember"];
  diagnostic?: ModuleScalarLocalDiagnostic;
};

export type ModuleCollectionIndexReferenceResolution = ModuleScalarReferenceResolution & {
  collectionValueId: string | null;
  collectionLength: number | null;
  targetSourceOrder: number | null;
};

export type ModuleOptionalCollectionMatchResolution = {
  readonly reference: ModuleCollectionIndexReferenceResolution;
  readonly match: ScalarExpressionResolvedOptionalCollectionMatch;
};

export type ModuleScalarMatchBinder = { readonly name: string; readonly bindingId: string | null; readonly type: ScalarType | null };

export type ModuleCollectionMatchBinder = {
  readonly name: string;
  readonly bindingId: string;
  readonly valueType: DslArrayValueType;
  readonly collectionValueId: string;
  readonly collectionLength: number | null;
  readonly targetSourceOrder: number;
};

export type ModuleGeometryPropertyReferenceResolution = {
  authoredModuleMember?: true;
  authoredOrdinaryMember?: true;
  authoredRecordGeometry?: true;
  target: ModuleGeometryPropertySourceTarget | ModuleRecordFieldSourceTarget | null;
  type: ScalarExpressionType | null;
  resolution: ModuleGeometryPropertyReference["resolution"];
  diagnostic?: ModuleScalarLocalDiagnostic;
};

export type ModuleGeometryBuiltinReferenceInput = {
  builtinName: BuiltinFunctionName;
  argumentIndex: number;
  name: string;
  span: DslSpan;
  expectedGeometryType: ModuleGeometryInterfaceType;
  endpointKey?: "start" | "end";
  scalarMatchBinders?: readonly ModuleScalarMatchBinder[];
};

export type ModuleGeometryBuiltinReferenceResolver = (
  reference: ModuleGeometryBuiltinReferenceInput
) => ModuleGeometryReferenceSemantic;

const localIssue = (code: string, span: DslSpan, message: string, extra: Partial<ModuleScalarLocalDiagnostic> = {}): ModuleScalarLocalDiagnostic => ({
  code,
  span,
  message,
  presentation: { key: `diagnostic.${code}` },
  ...extra
});

/** Root and Module use the same typed match receiver for collection
 * cardinality and geometry member properties. */
export const resolveCollectionMatchBinderProperty = (
  collectionMatchBinder: ModuleCollectionMatchBinder,
  reference: ModuleGeometryPropertyReferenceInput
): ModuleGeometryPropertyReferenceResolution => {
  if (reference.occurrenceIndex) {
    const memberType = collectionMatchBinder.valueType.elementType;
    const property = reference.property;
    const supported = memberType.kind === "point" ? (property === "x" || property === "y")
      : (memberType.kind === "line" || memberType.kind === "path") && property === "length";
    const type = supported ? { kind: "number" as const } : null;
    if (!isDslGeometryValueType(memberType) || !type) {
      return {
        target: null,
        type: null,
        resolution: "invalid",
        diagnostic: localIssue(
          "module-unknown-geometry-property",
          reference.span,
          `geometry property「${reference.property}」を解決できません。`,
          { presentation: { key: "diagnostic.module-unknown-geometry-property", parameters: { property: reference.property } } }
        )
      };
    }
    return {
      target: {
        kind: "geometryCollectionIndexProperty",
        sourceLocalMatchBinder: true,
        collectionValueId: collectionMatchBinder.collectionValueId,
        collectionLength: collectionMatchBinder.collectionLength,
        targetSourceOrder: collectionMatchBinder.targetSourceOrder,
        elementInterfaceType: memberType.kind,
        index: reference.occurrenceIndex,
        property,
        referenceSpan: reference.span,
        nameSpan: reference.elementNameSpan,
        ...(reference.occurrenceRange ? { occurrenceRange: reference.occurrenceRange } : {})
      },
      type,
      resolution: "resolved"
    };
  }
  if (reference.property === "length") {
    return {
      target: {
        kind: "collectionValueLength",
        sourceLocalMatchBinder: true,
        statementId: collectionMatchBinder.bindingId,
        statementIndex: collectionMatchBinder.targetSourceOrder,
        valueId: collectionMatchBinder.bindingId,
        valueType: collectionMatchBinder.valueType,
        length: collectionMatchBinder.collectionLength
      },
      type: { kind: "number" },
      resolution: "resolved"
    };
  }
  return {
    target: null,
    type: null,
    resolution: "invalid",
    diagnostic: localIssue(
      "module-geometry-property-reference",
      reference.span,
      `collection match binder「${reference.elementName}」はlength access またはindexing で利用してください。`
    )
  };
};

export const collectionMatchBinderPropertyMetadata = (
  binder: ModuleCollectionMatchBinder, reference: ModuleGeometryPropertyReferenceInput
): ScalarExpressionResolvedGeometryProperty | null => {
  const result = resolveCollectionMatchBinderProperty(binder, reference);
  return result.target && result.target.kind !== "recordField" && result.type
    ? geometryPropertyMetadataFor(result.target, result.type) : null;
};

const scalarTypeFromTarget = (target: ModuleSourceTarget, resolution: ModuleScalarReferenceResolution): ScalarExpressionType | null => {
  if (target.kind === "parameter") return resolution.type;
  return resolution.type;
};

const geometryPropertyMetadataFor = (
  target: ModuleGeometryPropertySourceTarget,
  type: ScalarExpressionType
): ScalarExpressionResolvedGeometryProperty => {
  if (target.kind === "collectionValueLength" || target.kind === "collectionParameterLength" || target.kind === "deferredModuleCollectionExportLength") {
    return {
      kind: "collection",
      collectionValueId: target.kind === "collectionValueLength"
        ? target.valueId
        : target.kind === "collectionParameterLength"
          ? `${target.definitionStatementId}:parameter:${target.parameterIndex}`
          : JSON.stringify([target.instanceStatementId, target.exportName]),
      collectionLength: target.kind === "collectionValueLength" ? target.length : null,
      targetSourceOrder: target.kind === "collectionValueLength"
        ? target.statementIndex
        : target.kind === "deferredModuleCollectionExportLength"
          ? target.instanceStatementIndex
          : -1,
      type: { kind: "number" }
    };
  }
  if (target.kind === "geometryCollectionIndexProperty") {
    return {
      kind: "geometryCollectionIndex",
      target: {
        kind: "geometryCollectionIndex",
        statementId: target.collectionValueId,
        statementIndex: target.targetSourceOrder,
        geometryType: target.elementInterfaceType === "point" ? "point" : "path",
        collectionValueId: target.collectionValueId,
        collectionLength: target.collectionLength,
        targetSourceOrder: target.targetSourceOrder,
        index: null,
        ...(target.stagePath ? { stagePath: target.stagePath } : {})
      },
      targetSourceOrder: target.targetSourceOrder,
      declaredMemberGeometryType: target.elementInterfaceType,
      property: target.property,
      ...(target.pointKey ? { pointKey: target.pointKey } : {}),
      type
    };
  }
  if (target.kind === "sourceGeometryProperty") {
    return { elementId: target.statementId, property: target.property, targetSourceOrder: target.statementIndex, ...(target.stagePath ? { stagePath: target.stagePath } : {}), type };
  }
  if (target.kind === "deferredModuleExportProperty") {
    return { elementId: target.instanceStatementId, property: target.property, targetSourceOrder: target.instanceStatementIndex, ...(target.stagePath ? { stagePath: target.stagePath } : {}), type };
  }
  if (target.kind === "geometryValueProperty") {
    return {
      kind: "geometryValue",
      occurrence: { sourceStatementId: target.statementId, instancePath: [] },
      property: target.property,
      targetSourceOrder: target.statementIndex,
      ...(target.stagePath ? { stagePath: target.stagePath } : {}),
      type
    };
  }
  if (target.kind === "geometryValueForBinder") {
    return { kind: "geometryValueForBinder", binderId: target.binderId, property: target.property, ...(target.pointKey ? { pointKey: target.pointKey } : {}), targetSourceOrder: target.statementIndex, ...(target.stagePath ? { stagePath: target.stagePath } : {}), type };
  }
  if (target.kind === "forGroupOccurrenceProperty") {
    return {
      kind: "forGroupOccurrence",
      templateElementId: target.statementId,
      property: target.property,
      targetSourceOrder: target.statementIndex,
      index: null,
      ...(target.pointKey ? { pointKey: target.pointKey } : {}),
      ...(target.stagePath ? { stagePath: target.stagePath } : {}),
      type
    };
  }
  if (target.kind === "geometryCarry") {
    return {
      kind: "geometryCarry",
      bindingId: target.bindingId,
      property: target.property,
      ...(target.pointKey ? { pointKey: target.pointKey } : {}),
      targetSourceOrder: target.statementIndex,
      type
    };
  }
  if (target.kind === "recordField" || target.kind === "constructionInputScalarSlot") {
    throw new Error("moduleScalarExpression: scalar slots are lowered as scalar references");
  }
  return { elementId: target.kind === "instanceViewMemberProperty" ? target.member.definitionStatementId : target.definitionStatementId,
    property: target.property, targetSourceOrder: -1, type };
};

const isBuiltinGeometryParameterType = (
  type: unknown
): type is ModuleGeometryInterfaceType | { readonly kind: "geometryEndpoint" } =>
  type === "point" || type === "line" || type === "path" ||
  (typeof type === "object" && type !== null && "kind" in type && type.kind === "geometryEndpoint");

const resolveAndTypecheck = ({
  ast,
  sourceText,
  expectedType,
  resolveReference,
  resolveCollectionIndex,
  resolveOptionalCollectionMatch,
  resolveOptionalGeometryMatch,
  withGeometryMatchBinding,
  resolveBareReference,
  resolveGeometryProperty,
  resolveLoopMember,
  resolveAuthoredGeometryProperty,
  resolveAuthoredScalarMember,
  resolveStaticName,
  canResolveAuthoredCollectionIndex,
  resolveOptionalMember,
  resolveGeometryBuiltin,
  earlierCallArguments,
  inheritedCollectionMatchBinders = []
}: {
  ast: ScalarExpressionAst;
  sourceText?: string;
  expectedType: ScalarExpressionType | null;
  resolveReference: (reference: { name: string; span: DslSpan }) => ModuleScalarReferenceResolution;
  resolveCollectionIndex?: (reference: { name: string; span: DslSpan; recordField?: ModuleRecordFieldSourceTarget; authoredMember?: Extract<ScalarExpressionAst, { kind: "collectionIndex" }>["authoredMember"] }) => ModuleCollectionIndexReferenceResolution;
  resolveOptionalCollectionMatch?: (reference: { name: string; span: DslSpan }) => ModuleOptionalCollectionMatchResolution | null;
  resolveOptionalGeometryMatch?: (node: ScalarExpressionAst, binders:readonly ModuleScalarMatchBinder[]) => ModuleGeometryReferenceSemantic | null;
  withGeometryMatchBinding?: <T>(name: string, binderId: string, reference: ModuleGeometryReferenceSemantic, run: () => T) => T;
  resolveBareReference?: (reference: { name: string; span: DslSpan }) => ModuleScalarReferenceResolution | null;
  resolveGeometryProperty?: (reference: ModuleGeometryPropertyReferenceInput) => ModuleGeometryPropertyReferenceResolution;
  resolveLoopMember?: (access: AuthoredLoopMemberAccess) => import("./moduleSemanticTypes").LoopMemberSourceTarget | null;
  resolveAuthoredGeometryProperty?: ResolveAuthoredModuleGeometryProperty;
  resolveAuthoredScalarMember?: ResolveAuthoredScalarMember;
  resolveStaticName?: (operand: ScalarExpressionAst) => Omit<ModuleStaticNameReference, "callSpan"> | null;
  canResolveAuthoredCollectionIndex?: (member: AuthoredCollectionMember) => boolean;
  resolveOptionalMember?: (reference: ModuleOptionalMemberReferenceInput) => ModuleOptionalMemberReference;
  resolveGeometryBuiltin?: ModuleGeometryBuiltinReferenceResolver;
  earlierCallArguments?: ReadonlyMap<string, ModuleScalarExpressionSemantic>;
  inheritedCollectionMatchBinders?: readonly ModuleCollectionMatchBinder[];
}): { semantic: ModuleScalarExpressionSemantic; diagnostics: ModuleScalarLocalDiagnostic[] } => {
  const diagnostics: ModuleScalarLocalDiagnostic[] = [];
  const resolvedReferences: ModuleScalarReference[] = [];
  const staticNames: ModuleStaticNameReference[] = [];
  let hasDeferredSourceName = false;
  const localArgumentOccurrences = new Map<number, ModuleScalarExpressionSemantic>();
  const geometryProperties: ModuleGeometryPropertyReference[] = [];
  const loopMemberReferences = new Map<number, import("./moduleSemanticTypes").LoopMemberSourceTarget>();
  const loopMemberSites: {span:DslSpan;target:import("./moduleSemanticTypes").LoopMemberSourceTarget}[] = [];
  const geometryBuiltinArguments: ModuleGeometryBuiltinArgumentSemantic[] = [];
  const geometryPropertyReferences = new Map<number, ScalarExpressionResolvedGeometryProperty | null>();
  const optionalMemberReferences = new Map<number, ScalarExpressionResolvedOptionalMember | null>();
  const optionalMembers: ModuleOptionalMemberReference[] = [];
  const resolvedTypes: ScalarExpressionResolvedReference[] = [];
  const resolvedChoiceTypes = new Map<number, ScalarType>();
  const optionalCollectionMatchesBySpanStart = new Map<number, ModuleOptionalCollectionMatchResolution>();
  let invalidGeometryProperty = false;
  // The scalar resolver and all index sub-analyses share the typed lexical
  // scope of the current match arm. Shadowed names are never inherited.
  let activeMatchBindings = new Map<string, ScalarExpressionLocalBinding>();
  const scalarMatchBinders = (): ModuleScalarMatchBinder[] =>
    [...activeMatchBindings].map(([name, binding]) =>
      "type" in binding ? { name, bindingId: binding.id, type: binding.type } : { name, bindingId: null, type: null });
  const matchScope = () => ({ scalarMatchBinders: scalarMatchBinders() });
  const projectedOperands = new Map<string, TypedScalarExpression[]>();
  const recordProjectedOperand = (owner: DslSpan, operand: TypedScalarExpression) => {
    const key = owner.start + ":" + owner.end;
    const rows = projectedOperands.get(key) ?? [];
    if (!rows.some(row => row.span.start === operand.span.start && row.span.end === operand.span.end)) rows.push(operand);
    projectedOperands.set(key, rows);
  };


  const resolveNodeReference = (
    node: Extract<ScalarExpressionAst, { kind: "reference" }>, authored?: ModuleScalarReferenceResolution
  ): ScalarExpressionType | null => {
    const found = { name: node.name, span: node.span };
    const resolution = authored ?? resolveReference(found);
    resolvedReferences.push({ ...found, nameSpan: node.nameSpan, target: resolution.target, resolution: resolution.resolution,
      ...(authored ? { authoredMember: true as const } : {}),
      ...(authored?.blockedAuthoredMember ? { blockedAuthoredMember: authored.blockedAuthoredMember } : {}) });

    if (resolution.diagnostic) diagnostics.push(resolution.diagnostic);
    resolvedTypes.push({ kind: "resolvedType", bindingId: null, type: resolution.target ? scalarTypeFromTarget(resolution.target, resolution) : null });
    return resolution.target ? scalarTypeFromTarget(resolution.target, resolution) : null;
  };

  const resolveOptional = (
    node: Extract<ScalarExpressionAst, { kind: "optionalMember" }>,
    authoredOperator?: ModuleOptionalMemberReferenceInput["authoredOperator"]
  ): boolean => {
    const resolution = resolveOptionalMember?.({
      member: node.member, receiver: node.receiver, span: node.span,
      receiverSpan: node.receiver.span, memberSpan: node.memberSpan, authoredOperator
    });
    if (!resolution) return false;
    optionalMembers.push(authoredOperator ? { ...resolution, authoredOperator: true } : resolution);
    optionalMemberReferences.set(node.span.start, {
      receiverType: resolution.receiverType,
      memberType: resolution.memberType,
      target: null
    });
    return true;
  };

  const checkResolved = (
    checkAst: ScalarExpressionAst,
    checkExpected: ScalarExpressionType | null,
    checkReferences: readonly ScalarExpressionResolvedReference[],
    locals?: ReadonlyMap<string, ScalarExpressionLocalBinding>
  ) => {
    const geometryBuiltinArgumentTargets = new Map<number, ScalarExpressionResolvedGeometryTarget | null>();
    const geometryEndpointArgumentTargets = new Map<number, {
      endpointKey: "start" | "end";
      target: ScalarExpressionResolvedGeometryTarget | null;
    }>();
    for (const occurrence of geometryBuiltinArguments) {
      const target = typecheckGeometryTarget(occurrence.reference, occurrence.expectedGeometryType);
      geometryBuiltinArgumentTargets.set(occurrence.span.start, target);
      if (occurrence.endpointKey) geometryEndpointArgumentTargets.set(occurrence.span.start, {
        endpointKey: occurrence.endpointKey,
        target
      });
    }
    return typecheckScalarExpression(checkAst, {
      expectedType: checkExpected,
      references: checkReferences,
      initialLocalBindings: locals,
      observeProjectedOperand: recordProjectedOperand,
      geometryBuiltinArguments: geometryBuiltinArgumentTargets,
      geometryEndpointArguments: geometryEndpointArgumentTargets,
      geometryPropertyReferences,
      loopMemberReferences,
      optionalMemberReferences,
      resolveSourceName: operand => {
        if (operand.kind !== "reference") return undefined;
        const reference = resolvedReferences.find(row => row.span.start === operand.span.start && row.span.end === operand.span.end);
        const kind = reference?.target?.kind;
        if (kind !== "parameter" && kind !== "moduleLocal" && kind !== "documentBinding" && kind !== "deferredModuleScalarExport") return undefined;
        // This pass stores the source AST, not a runtime value. The actual
        // occurrence and caller/default bindings are owned by runtime lowering.
        hasDeferredSourceName = true;
        return null;
      },
      resolveLocalArgument: (name, useSpan) => {
        const prior = earlierCallArguments?.get(name);
        if (!prior?.checkedBezierArgument || prior.type?.kind !== "number") return undefined;
        localArgumentOccurrences.set(useSpan.start, prior);
        return prior.checkedBezierArgument;
      },
      resolveChoiceLiteral: (_raw, _expected, span) => resolvedChoiceTypes.get(span.start)
    });
  };

  const retainLoopMember = (
    node: Extract<ScalarExpressionAst,{kind:"referenceAccess"}>,
    target: import("./moduleSemanticTypes").LoopMemberSourceTarget,
    boundNames: ReadonlySet<string>,
    collectionMatchBinders: ReadonlyMap<string, ModuleCollectionMatchBinder>
  ): ScalarExpressionAst => {
    loopMemberReferences.set(node.span.start,target);
    loopMemberSites.push({span:node.span,target});
    return {...node,postfix:node.postfix.map(part=>part.kind==="index"?{...part,index:resolve(part.index,boundNames,collectionMatchBinders)}:part)};
  };
  const resolve = (
    node: ScalarExpressionAst,
    boundNames: ReadonlySet<string> = new Set(),
    collectionMatchBinders: ReadonlyMap<string, ModuleCollectionMatchBinder> = new Map(),
    authoredResolution?: ModuleGeometryPropertyReferenceResolution
  ): ScalarExpressionAst => {
    switch (node.kind) {
      case "referenceAccess": {
        const loopAccess = projectAuthoredLoopMember(node);
        const loopTarget = loopAccess && !boundNames.has(loopAccess.receiver.name) && resolveLoopMember?.(loopAccess);
        if (loopTarget) return retainLoopMember(node,loopTarget,boundNames,collectionMatchBinders);
        const collectionIndex = projectAuthoredCollectionIndex(node) ?? projectAuthoredPublicCollectionIndex(node);
        if (collectionIndex && (!collectionIndex.authoredMember ||
            !boundNames.has(collectionIndex.authoredMember.receiver.name) && canResolveAuthoredCollectionIndex?.(collectionIndex.authoredMember))) {
          return resolve(collectionIndex, boundNames, collectionMatchBinders);
        }
        // Resolve the receiver's authored ordinary-member chain before
        // consuming its final subscript. The first member could be a public
        // Module export or a nominal Record field; syntax alone cannot
        // decide. This also preserves fixed and computed index identity.
        const trailingIndex=node.postfix.at(-1);
        const prefix=node.postfix.slice(0,-1);
        const receiverName=node.receiver.kind==="reference"?node.receiver.name:null;
        const localReceiver=receiverName&&boundNames.has(receiverName)
          ? scalarMatchBinders().find(binding=>binding.name===receiverName) : undefined;
        const memberIndexChain=trailingIndex?.kind==="index"&&prefix.length>0&&
          prefix.every(part=>part.kind==="member"&&!part.optional);
        if(memberIndexChain&&localReceiver?.type){
          // A scalar binder shadows any same-named instance. It cannot
          // become a nominal Record field receiver by spelling alone.
          diagnostics.push(localIssue("module-geometry-property-reference",node.span,
            "scalar binder は Record の field を持ちません。",{authoredSourceProof:true}));
          // Keep the exact failed authored index receipt so the root scalar
          // pass retains this proven error rather than falling back to an
          // outer Instance or emitting a typeless initializer.
          resolvedReferences.push({name:receiverName!,nameSpan:node.receiver.span,span:node.span,
            target:null,resolution:"invalid",recordFieldCollectionIndexSpan:node.span});
          invalidGeometryProperty=true;
          return node;
        }
        if(trailingIndex?.kind==="index"&&trailingIndex.index.kind!=="numberLiteral"&&prefix.length>=2&&
            memberIndexChain&&!(node.receiver.kind==="reference"&&boundNames.has(node.receiver.name))){
          const last=prefix.at(-1)!;
          if(last.kind==="member"){
            const access={...node,span:{start:node.span.start,end:last.nameRange.end},postfix:prefix};
            const proof=resolveAuthoredGeometryProperty?.(access,scalarMatchBinders(),true);
            if(proof&&(proof.resolution.target?.kind==="recordField"&&
                proof.resolution.target.record.kind==="deferredModuleRecordExport" ||
                proof.resolution.diagnostic?.code==="module-record-field-unknown")){
              return resolve({kind:"recordFieldCollectionIndex",span:node.span,
                receiver:proof.node,index:trailingIndex.index,indexRange:trailingIndex.range},
                boundNames,collectionMatchBinders,proof.resolution);
            }
          }
        }
        const recordFieldIndex = projectAuthoredRecordFieldCollectionIndex(node);
        if (recordFieldIndex) return resolve(recordFieldIndex, boundNames, collectionMatchBinders);
        const member = node.postfix[0];
        if (node.postfix.length === 1 && member?.kind === "member" && !member.optional &&
            node.receiver.kind === "reference" && !node.receiver.localArgumentDotSpan && !boundNames.has(node.receiver.name)) {
          const resolution = resolveAuthoredScalarMember?.(node.receiver, member, node.span);
          if (resolution) {
            const reference = {
              kind: "reference" as const, name: `${node.receiver.name}.${member.name}`, span: node.span,
              nameSpan: { start: node.receiver.nameSpan.start, end: member.nameRange.end }
            };
            resolveNodeReference(reference, resolution);
            return reference;
          }
        }
        if (node.postfix.length === 1 && member?.kind === "member" && !member.optional && member.name === "length" &&
            node.receiver.kind === "reference" && collectionMatchBinders.has(node.receiver.name) && resolveGeometryProperty) {
          // A matched collection is required in this arm. Its local binder
          // owns .length; an outer declaration with the same name cannot.
          const projected = {
            kind: "geometryProperty" as const, span: node.span, elementName: node.receiver.name,
            elementNameSpan: node.receiver.nameSpan, property: member.name, propertySpan: member.nameRange
          };
          const resolution = resolveGeometryProperty({ ...projected, collectionMatchBinders: [...collectionMatchBinders.values()], ...matchScope() });
          if (resolution.target?.kind === "collectionValueLength") {
            return resolve(projected, boundNames, collectionMatchBinders, { ...resolution, authoredOrdinaryMember: true });
          }
        }
        const guarded = projectAuthoredGuardedScalarAccess(node);
        if (guarded && resolveOptional(guarded.access, {
          role: guarded.role, span: guarded.access.operatorSpan, endpoint: guarded.endpoint, recordGeometry: guarded.recordGeometry, requiredMemberTail: guarded.requiredMemberTail
        })) return guarded.access;
        const constructionInput = projectAuthoredConstructionInput(node);
        if (constructionInput && resolveGeometryProperty) {
          return resolve(constructionInput, boundNames, collectionMatchBinders);
        }
        const indexed = projectAuthoredIndexedGeometryProperty(node);
        if (indexed && resolveGeometryProperty &&
            (!indexed.authoredCollectionMember || !boundNames.has(indexed.authoredCollectionMember.receiver.name))) {
          const resolution = resolveGeometryProperty({
            ...indexed, collectionMatchBinders: [...collectionMatchBinders.values()], ...matchScope()
          });
          if (resolution.target?.kind === "geometryCollectionIndexProperty" ||
              (resolution.target?.kind === "forGroupOccurrenceProperty" && resolution.target.index !== null) ||
              resolution.diagnostic?.code === "module-unknown-geometry-property") {
            return resolve(indexed, boundNames, collectionMatchBinders, resolution);
          }
        }
        const projected = resolveAuthoredGeometryProperty?.(node, scalarMatchBinders());
        if (!projected) {
          diagnostics.push(localIssue("module-geometry-property-reference", node.span, "図形属性と受け手が一致しません。"));
          if (indexed?.occurrenceIndex) {
            const index = resolve(indexed.occurrenceIndex, boundNames, collectionMatchBinders);
            return { ...node, postfix: node.postfix.map((part, i) => i === 0 && part.kind === "index" ? { ...part, index } : part) };
          }
          return node;
        }
        return resolve(projected.node, boundNames, collectionMatchBinders, projected.resolution);
      }
      case "pointOffset": // Geometry-only parser output is rejected by scalar type checking.
      case "numberLiteral":
      case "stringLiteral":
      case "booleanLiteral":
      case "noneLiteral":
        return node;
      case "unresolvedChoiceLiteral": {
        const bareReference = resolveBareReference?.({ name: node.raw, span: node.span });
        if (bareReference?.diagnostic) diagnostics.push(bareReference.diagnostic);
        if (bareReference?.target && bareReference.type) {
          resolvedReferences.push({ name: node.raw, nameSpan: node.span, span: node.span, target: bareReference.target, resolution: bareReference.resolution });
          if (bareReference.type.kind !== "optional") resolvedChoiceTypes.set(node.span.start, bareReference.type);
          if (bareReference.type.kind === "number") return { kind: "numberLiteral", span: node.span, value: 0 };
          if (bareReference.type.kind === "string") return { kind: "stringLiteral", span: node.span, value: "" };
          if (bareReference.type.kind === "boolean") return { kind: "booleanLiteral", span: node.span, value: false };
          return node;
        }
        // A value-for body has an explicit declared result element type, so a
        // bare choice option is resolved by that expected type just like a
        // normal typed scalar initializer. This keeps choice identity/order
        // in the common Module scalar owner without inventing a binder target
        // for a literal.
        const expectedChoiceType = expectedType?.kind === "optional" ? expectedType.valueType : expectedType;
        if (expectedChoiceType?.kind === "choice" && expectedChoiceType.options.includes(node.raw)) {
          resolvedChoiceTypes.set(node.span.start, expectedChoiceType);
        }
        return node;
      }
      case "reference":
        if (node.localArgumentDotSpan) return node;
        if (collectionMatchBinders.has(node.name)) {
          // A collection binder is not a scalar value; a bare read must
          // publish a failed resolution rather than omit the checker row.
          resolveNodeReference(node, { target: null, type: null, resolution: "invalid",
            diagnostic: localIssue("module-scalar-type-mismatch", node.span, "collection の局所束縛は scalar として使用できません。") });
          return node;
        }
        if (!boundNames.has(node.name)) {
          const collectionMatch = optionalCollectionMatchesBySpanStart.get(node.span.start);
          if (!collectionMatch) {
            resolveNodeReference(node);
          } else {
            const found = { name: node.name, nameSpan: node.nameSpan, span: node.span };
            resolvedReferences.push({
              ...found,
              target: collectionMatch.reference.target,
              resolution: collectionMatch.reference.resolution,
              collectionValueId: collectionMatch.match.collectionValueId,
              collectionLength: collectionMatch.match.collectionLength,
              targetSourceOrder: collectionMatch.match.targetSourceOrder,
              collectionElementType: scalarExpressionTypeOfDslValueType(collectionMatch.match.valueType.elementType),
              optionalCollectionMatch: collectionMatch.match
            });
            resolvedTypes.push(collectionMatch.match);
          }
        }
        return node;
      case "collectionIndex": {
        if (boundNames.has(node.name)) {
          const binder = collectionMatchBinders.get(node.name);
          if (binder) {
            const elementType = scalarExpressionTypeOfDslValueType(binder.valueType.elementType);
            resolvedReferences.push({
              name: node.name,
              nameSpan: node.nameSpan,
              span: node.span,
              target: null,
              resolution: "resolved",
              collectionValueId: binder.bindingId,
              collectionLength: binder.collectionLength,
              targetSourceOrder: binder.targetSourceOrder,
              collectionElementType: elementType
            });
            resolvedTypes.push({
              kind: "resolvedCollectionIndex",
              collectionValueId: binder.bindingId,
              collectionLength: binder.collectionLength,
              targetSourceOrder: binder.targetSourceOrder,
              type: elementType
            });
          } else {
            diagnostics.push(localIssue("module-collection-index-type", node.nameSpan, "match の局所束縛は collection 添字として使用できません。"));
          }
          return { ...node, index: resolve(node.index, boundNames, collectionMatchBinders) };
        }
        const base = { name: node.name, span: { start: node.span.start, end: node.nameSpan.end + 1 } };
        const resolution = resolveCollectionIndex
          ? resolveCollectionIndex({ ...base, authoredMember: node.authoredMember })
          : {
              ...resolveReference(base),
              collectionValueId: null,
              collectionLength: null,
              targetSourceOrder: null
            };
        resolvedReferences.push({
          ...base,
          nameSpan: node.nameSpan,
          ...(node.authoredMember ? { authoredCollectionIndexSpan: node.span } : {}),
          target: resolution.target,
          resolution: resolution.resolution,
          collectionValueId: resolution.collectionValueId,
          collectionLength: resolution.collectionLength,
          targetSourceOrder: resolution.targetSourceOrder,
          collectionElementType: resolution.type
        });
        if (resolution.diagnostic) diagnostics.push(resolution.diagnostic);
        const resolvedIndex: ScalarExpressionResolvedCollectionIndex = {
          kind: "resolvedCollectionIndex",
          collectionValueId: resolution.collectionValueId ?? "",
          collectionLength: resolution.collectionLength,
          targetSourceOrder: resolution.targetSourceOrder ?? -1,
          type: resolution.type
        };
        resolvedTypes.push(resolvedIndex);
        // Keep the recursively resolved index AST. A reflected numeric input
        // lowers to a scalar reference, whose type receipt must be consumed
        // by the very same node (not the pre-resolution authored syntax).
        return { ...node, index: resolve(node.index, boundNames, collectionMatchBinders) };
      }
      case "recordFieldCollectionIndex": {
        const receiver = node.receiver;
        const occurrenceIndex = receiver.occurrenceIndex
          ? resolve(receiver.occurrenceIndex, boundNames, collectionMatchBinders)
          : undefined;
        const baseName = `${receiver.elementName}.${receiver.property}`;
        const baseSpan = receiver.span;
        const nameSpan = { start: receiver.elementNameSpan.start, end: receiver.propertySpan.end };
        let propertyResolution: ModuleGeometryPropertyReferenceResolution = {
          target: null,
          type: null,
          resolution: "invalid",
          diagnostic: localIssue("module-geometry-property-reference", receiver.span, "record field を解決できません。")
        };

        if (authoredResolution) {
          propertyResolution=authoredResolution;
        } else if (resolveGeometryProperty) {
          propertyResolution = resolveGeometryProperty({
            elementName: receiver.elementName,
            property: receiver.property,
            elementNameSpan: receiver.elementNameSpan,
            propertySpan: receiver.propertySpan,
            span: receiver.span,
            ...(occurrenceIndex ? { occurrenceIndex } : {}),
            ...(receiver.occurrenceIndexSpan ? { occurrenceIndexSpan: receiver.occurrenceIndexSpan } : {}),
            ...(receiver.occurrenceRange ? { occurrenceRange: receiver.occurrenceRange } : {}),
            ...(receiver.authoredCollectionMember ? { authoredCollectionMember: receiver.authoredCollectionMember } : {}),
            collectionMatchBinders: [...collectionMatchBinders.values()], ...matchScope()
          });
        }

        geometryProperties.push({
          geometryName: receiver.elementName,
          property: receiver.property,
          elementNameSpan: receiver.elementNameSpan,
          propertySpan: receiver.propertySpan,
          span: receiver.span,
          target: propertyResolution.target,
          type: propertyResolution.type,
          resolution: propertyResolution.resolution
        });
        if (propertyResolution.diagnostic) diagnostics.push(propertyResolution.diagnostic);
        if (!propertyResolution.target) invalidGeometryProperty = true;

        const collectionResolution = propertyResolution.target
          ? resolveCollectionIndex
            ? resolveCollectionIndex({
                name: baseName,
                span: baseSpan,
                ...(propertyResolution.target.kind === "recordField" ? { recordField: propertyResolution.target } : {})
              })
            : {
                target: propertyResolution.target.kind === "recordField" ? propertyResolution.target : null,
                type: null,
                resolution: "invalid" as const,
                collectionValueId: null,
                collectionLength: null,
                targetSourceOrder: null,
                diagnostic: localIssue("module-collection-index-unavailable", baseSpan, `collection「${baseName}」を解決できません。`)
              }
          : {
              target: null,
              type: null,
              resolution: "invalid" as const,
              collectionValueId: null,
              collectionLength: null,
              targetSourceOrder: null
            };

        resolvedReferences.push({
          name: baseName,
          nameSpan,
          span: baseSpan,
          recordFieldCollectionIndexSpan: node.span,
          target: collectionResolution.target,
          resolution: collectionResolution.resolution,
          collectionValueId: collectionResolution.collectionValueId,
          collectionLength: collectionResolution.collectionLength,
          targetSourceOrder: collectionResolution.targetSourceOrder,
          collectionElementType: collectionResolution.type
        });
        resolvedTypes.push({
          kind: "resolvedCollectionIndex",
          collectionValueId: collectionResolution.collectionValueId ?? "",
          collectionLength: collectionResolution.collectionLength,
          targetSourceOrder: collectionResolution.targetSourceOrder ?? -1,
          type: collectionResolution.type
        });
        if (collectionResolution.diagnostic) diagnostics.push(collectionResolution.diagnostic);

        return {
          ...node,
          receiver: occurrenceIndex ? { ...receiver, occurrenceIndex } : receiver,
          index: resolve(node.index, boundNames, collectionMatchBinders)
        };
      }
      case "call": {
        if (node.name === "nameOf" && resolveStaticName) {
          const operand = node.args.length === 1 && node.args[0]?.kind === "positional" ? node.args[0].expression : null;
          const base = operand?.kind === "referenceAccess" ? operand.receiver : operand;
          const target = operand && base?.kind === "reference" && !boundNames.has(base.name) ? resolveStaticName(operand) : null;
          if (target) {
            staticNames.push({ ...target, callSpan: node.span });
            return { kind: "stringLiteral", span: node.span, value: target.value };
          }
          diagnostics.push(localIssue("source-name-unresolved", node.nameSpan,
            "nameOf には、アクセスできる名前付きの宣言を指定してください。"));
          // This is a source-identity operand, never a runtime dependency.
          return { kind: "stringLiteral", span: node.span, value: "" };
        }
        const definition = getBuiltinFunctionDefinition(node.name);
        const signature = definition?.signatures.find((candidate) =>
          (candidate.callingStyle === "named" && node.args.every(argument => argument.kind === "named")) ||
          (candidate.callingStyle === "positional" && candidate.parameters.length === node.args.length && node.args.every(argument => argument.kind === "positional"))
        );
        return {
          ...node,
          args: node.args.map((argument, argumentIndex) => {
            const parameterType = signature?.callingStyle === "named" && argument.kind === "named"
              ? signature.parameters.find(parameter => parameter.name === argument.name)?.type
              : signature?.parameters[argumentIndex]?.type;
            let sourceArgument = argument.expression;
            if (sourceArgument.kind==="referenceAccess" && parameterType!==undefined && isBuiltinGeometryParameterType(parameterType)) {
              const access=projectAuthoredLoopMember(sourceArgument);
              if(access){
                const target=!boundNames.has(access.receiver.name)&&resolveLoopMember?.(access);
                if(target)return {...argument,expression:retainLoopMember(sourceArgument,target,boundNames,collectionMatchBinders)};
                // A nominal Record may legitimately contain fields named
                // loop and item. Resolve its ordinary role only after the
                // lexical occurrence owner declined this authored access.
                sourceArgument=projectAuthoredBuiltinOperand(sourceArgument,parameterType)??sourceArgument;
              }
            }
            if (
              definition &&
              signature &&
              parameterType !== undefined &&
              isBuiltinGeometryParameterType(parameterType) &&
              ((sourceArgument.kind === "reference" && !sourceArgument.localArgumentDotSpan) || sourceArgument.kind === "collectionIndex" || sourceArgument.kind === "geometryProperty") &&
              resolveGeometryBuiltin
            ) {
              const isEndpointParameter = typeof parameterType !== "string" && parameterType.kind === "geometryEndpoint";
              const expectedGeometryType: ModuleGeometryInterfaceType = isEndpointParameter
                ? "path"
                : parameterType as ModuleGeometryInterfaceType;
              const endpointKey = isEndpointParameter && sourceArgument.kind === "geometryProperty"
                ? sourceArgument.property.split(".").at(-1)
                : undefined;
              const hasEndpointKey = endpointKey === "start" || endpointKey === "end";
              if (isEndpointParameter && !hasEndpointKey) {
                diagnostics.push(localIssue(
                  "builtin-geometry-argument-invalid",
                  sourceArgument.span,
                  `組み込み関数「${definition.name}」の引数には図形の始点または終点を明示してください。`,
                  {
                    presentation: {
                      key: "diagnostic.builtin-geometry-argument-invalid-endpoint",
                      parameters: { function: definition.name, reference: sourceText?.slice(sourceArgument.span.start, sourceArgument.span.end) ?? "geometry endpoint" }
                    }
                  }
                ));
              }
              const endpointBaseName = isEndpointParameter && sourceArgument.kind === "geometryProperty"
                ? `${sourceArgument.elementName}${sourceArgument.occurrenceIndex ? `[${sourceText?.slice(sourceArgument.occurrenceIndex.span.start, sourceArgument.occurrenceIndex.span.end) ?? ""}]` : ""}${sourceArgument.property.split(".").slice(0, hasEndpointKey ? -1 : undefined).filter(Boolean).map((part) => `.${part}`).join("")}`
                : null;
              const canonicalArgumentIndex = signature.callingStyle === "named" && argument.kind === "named"
                ? signature.parameters.findIndex(parameter => parameter.name === argument.name)
                : argumentIndex;
              const reference = resolveGeometryBuiltin({
                builtinName: definition.name,
                argumentIndex: canonicalArgumentIndex,
                ...matchScope(),
                name: sourceArgument.kind === "reference"
                  ? sourceArgument.name
                  : endpointBaseName ?? sourceText?.slice(sourceArgument.span.start, sourceArgument.span.end) ?? (sourceArgument.kind === "collectionIndex" ? sourceArgument.name : `${sourceArgument.elementName}.${sourceArgument.property}`),
                span: isEndpointParameter && sourceArgument.kind === "geometryProperty" && sourceArgument.endpointReceiverSpan
                  ? sourceArgument.endpointReceiverSpan : sourceArgument.span,
                expectedGeometryType,
                ...(hasEndpointKey ? { endpointKey: endpointKey as "start" | "end" } : {})
              });
              geometryBuiltinArguments.push({
                builtinName: definition.name,
                callSpan: node.span,
                argumentIndex: canonicalArgumentIndex,
                span: sourceArgument.span,
                ...(signature.callingStyle === "named" && canonicalArgumentIndex >= 0 && argument.kind === "named" &&
                  node.args.filter(arg => arg.kind === "named" && arg.name === argument.name).length === 1
                  ? { labelSpan: argument.nameSpan } : {}),
                expectedGeometryType,
                ...(hasEndpointKey ? { endpointKey: endpointKey as "start" | "end" } : {}),
                reference
              });
              // Collection and generated geometry operands consume the
              // receiver's resolution before the scalar index in the common
              // typechecker. Preserve the rewritten typed index AST as well
              // (including local match binders) instead of discarding it.
              if ((sourceArgument.kind === "reference" || sourceArgument.kind === "collectionIndex") && !boundNames.has(sourceArgument.name)) {
                resolvedTypes.push({
                  kind: "resolvedGeometry",
                  target: typecheckGeometryTarget(reference, expectedGeometryType)
                });
              }
              if(sourceArgument.kind==="collectionIndex")return {...argument,expression:{
                ...sourceArgument,index:resolve(sourceArgument.index,boundNames,collectionMatchBinders)
              }};
              if(sourceArgument.kind==="geometryProperty"&&sourceArgument.occurrenceIndex)return {...argument,expression:{
                ...sourceArgument,occurrenceIndex:resolve(sourceArgument.occurrenceIndex,boundNames,collectionMatchBinders)
              }};
              return sourceArgument===argument.expression?argument:{...argument,expression:sourceArgument};
            }
            return { ...argument, expression: resolve(sourceArgument, boundNames, collectionMatchBinders) };
          })
        };
      }
      case "optionalMember":
        resolveOptional(node);
        return node;
      case "geometryProperty":
        if (!resolveGeometryProperty && !authoredResolution) {
          diagnostics.push(localIssue("module-geometry-property-reference", node.span, "module の scalar expression では geometry property を解決できません。"));
          geometryProperties.push({ geometryName: node.elementName, property: node.property, elementNameSpan: node.elementNameSpan, propertySpan: node.propertySpan, span: node.span, target: null, type: null, resolution: "invalid" });
          geometryPropertyReferences.set(node.span.start, null);
          invalidGeometryProperty = true;
          return node;
        }
        {
          const resolution = authoredResolution ?? resolveGeometryProperty!({
            elementName: node.elementName,
            property: node.property,
            elementNameSpan: node.elementNameSpan,
            propertySpan: node.propertySpan,
            span: node.span,
            ...(node.occurrenceIndex ? { occurrenceIndex: node.occurrenceIndex } : {}),
            ...(node.occurrenceIndexSpan ? { occurrenceIndexSpan: node.occurrenceIndexSpan } : {}),
            ...(node.occurrenceRange ? { occurrenceRange: node.occurrenceRange } : {}),
            collectionMatchBinders: [...collectionMatchBinders.values()], ...matchScope()
          });
          // Record-field resolution owns and typechecks its selected record
          // index. The scalar AST below becomes one reference, so feeding its
          // removed index into this pass leaves an unconsumed resolution.
          const firstIndexResolution = resolvedTypes.length;
          const occurrenceIndex = node.occurrenceIndex
            ? resolve(node.occurrenceIndex, boundNames, collectionMatchBinders)
            : undefined;
          if (resolution.target?.kind === "recordField") {
            const indexReferences = resolvedTypes.splice(firstIndexResolution);
            if (occurrenceIndex) {
              const checkedIndex = checkResolved(occurrenceIndex, { kind: "number" }, indexReferences, activeMatchBindings);
              if (checkedIndex.type?.kind === "number") recordProjectedOperand(node.span, checkedIndex.typed);
            }
          }
          geometryProperties.push({
            geometryName: node.elementName,
            property: node.property,
            elementNameSpan: node.elementNameSpan,
            propertySpan: node.propertySpan,
            span: node.span,
            target: resolution.target,
            type: resolution.type,
            resolution: resolution.resolution,
            ...(resolution.authoredModuleMember ? { authoredModuleMember: true as const } : {}),
            ...(resolution.authoredOrdinaryMember ? { authoredOrdinaryMember: true as const } : {}),
            ...(resolution.authoredRecordGeometry ? { authoredRecordGeometry: true as const } : {})
          });
          if (resolution.target?.kind === "recordField" || resolution.target?.kind === "constructionInputScalarSlot") {
            const target: ModuleSourceTarget = resolution.target.kind === "constructionInputScalarSlot"
              ? { kind: "moduleLocal", statementId: resolution.target.statementId, statementIndex: resolution.target.statementIndex }
              : resolution.target;
            const recordReference = {
              name: `${node.elementName}.${node.property}`,
              nameSpan: { start: node.elementNameSpan.start, end: node.propertySpan.end },
              span: node.span,
              target,
              resolution: resolution.resolution === "resolved" ? "resolved" as const : "invalid" as const
            };
            resolvedReferences.push(recordReference);
            resolvedTypes.push({ kind: "resolvedType", bindingId: null, type: resolution.type });
            if (resolution.diagnostic) diagnostics.push(resolution.diagnostic);
            return {
              kind: "reference",
              span: node.span,
              nameSpan: recordReference.nameSpan,
              name: recordReference.name
            };
          }
          geometryPropertyReferences.set(
            node.span.start,
            resolution.target && resolution.type
              ? geometryPropertyMetadataFor(resolution.target, resolution.type)
              : null
          );
          if (resolution.diagnostic) diagnostics.push(resolution.diagnostic);
          if (!resolution.target) invalidGeometryProperty = true;
          // Typecheck the resolved ordinal, not the original AST: a numeric
          // construction-input property in it may now be a scalar reference.
          return occurrenceIndex ? { ...node, occurrenceIndex } : node;
        }
      case "group": return { ...node, expression: resolve(node.expression, boundNames, collectionMatchBinders) };
      case "unary": return { ...node, operand: resolve(node.operand, boundNames, collectionMatchBinders) };
      case "valueIf": {
        const condition = resolve(node.condition, boundNames, collectionMatchBinders);
        return {
          ...node,
          condition,
          thenBranch: resolve(node.thenBranch, boundNames, collectionMatchBinders),
          elseBranch: node.elseBranch ? resolve(node.elseBranch, boundNames, collectionMatchBinders) : null
        };
      }
      case "valueMatch": {
        const collectionMatch = node.scrutinee.kind === "reference" && !boundNames.has(node.scrutinee.name)
          ? resolveOptionalCollectionMatch?.({ name: node.scrutinee.name, span: node.scrutinee.span }) ?? null
          : null;
        if (collectionMatch && node.scrutinee.kind === "reference" && !boundNames.has(node.scrutinee.name)) {
          optionalCollectionMatchesBySpanStart.set(node.scrutinee.span.start, collectionMatch);
        }
        const firstScrutineeReference = resolvedTypes.length;
        const geometryMatch = !collectionMatch && !(node.scrutinee.kind === "reference" && boundNames.has(node.scrutinee.name))
          ? resolveOptionalGeometryMatch?.(node.scrutinee,scalarMatchBinders()) ?? null : null;
        const scrutinee = geometryMatch && isDslOptionalValueType(geometryMatch.valueType)
          ? (() => {
              const name = geometryMatch.source;
              const nameSpan = geometryMatch.nameSpan ?? geometryMatch.span;
              resolvedReferences.push({name,nameSpan,span:geometryMatch.span,target:geometryMatch.target,
                resolution:geometryMatch.resolution === "deferred" ? "resolved" : geometryMatch.resolution,
                optionalGeometryMatch:geometryMatch});
              resolvedTypes.push({kind:"resolvedOptionalGeometryMatch",type:geometryMatch.valueType,target:null});
              return {kind:"reference" as const,name,nameSpan,span:geometryMatch.span};
            })()
          : resolve(node.scrutinee, boundNames, collectionMatchBinders);
        const scrutineeType = !collectionMatch && node.arms.some(arm => arm.label === "some" && arm.binder)
          ? checkResolved(scrutinee, null, resolvedTypes.slice(firstScrutineeReference), activeMatchBindings).type
          : null;
        const scalarBinderType = isDslOptionalValueType(scrutineeType) ? scalarTypeOfDslValueType(scrutineeType.valueType) : null;
        return {
          ...node,
          scrutinee,
          arms: node.arms.map((arm) => {
            const binderId = collectionMatch && arm.label === "some" && arm.binder
              ? optionalMatchBinderId(node.span.start, arm.labelSpan.start, arm.binderSpan?.start ?? arm.labelSpan.end)
              : null;
            const localBinders = binderId && arm.binder && collectionMatch
              ? new Map([...collectionMatchBinders, [arm.binder, {
                  name: arm.binder,
                  bindingId: binderId,
                  valueType: collectionMatch.match.valueType,
                  collectionValueId: binderId,
                  collectionLength: collectionMatch.match.collectionLength,
                  targetSourceOrder: collectionMatch.match.targetSourceOrder
                }]])
              : arm.binder && collectionMatchBinders.has(arm.binder)
                ? new Map([...collectionMatchBinders].filter(([name]) => name !== arm.binder))
                : collectionMatchBinders;
            const previousBindings = activeMatchBindings;
            if (arm.binder) {
              const id = optionalMatchBinderId(node.span.start, arm.labelSpan.start, arm.binderSpan?.start ?? arm.labelSpan.end);
              activeMatchBindings = new Map(previousBindings);
              activeMatchBindings.set(arm.binder, arm.label === "some" && scalarBinderType
                ? { id, type: scalarBinderType }
                : binderId && collectionMatch ? { id, collectionValueType: collectionMatch.match.valueType } : { invalid: true });
            }
            try {
              const resolveArm = () => resolve(arm.expression, arm.binder ? new Set([...boundNames, arm.binder]) : boundNames, localBinders);
              const expression = arm.label === "some" && arm.binder && geometryMatch && withGeometryMatchBinding
                ? withGeometryMatchBinding(arm.binder, optionalMatchBinderId(node.span.start, arm.labelSpan.start, arm.binderSpan?.start ?? arm.labelSpan.end), geometryMatch, resolveArm)
                : resolveArm();
              return { ...arm, expression };
            } finally { activeMatchBindings = previousBindings; }
          })
        };
      }
      case "binary": {
        const left = resolve(node.left, boundNames, collectionMatchBinders);
        return { ...node, left, right: resolve(node.right, boundNames, collectionMatchBinders) };
      }
    }
  };

  const inheritedCollections = new Map(inheritedCollectionMatchBinders.map(binding => [binding.name, binding]));
  const resolvedAst = resolve(ast, new Set(inheritedCollections.keys()), inheritedCollections);
  const checked = checkResolved(resolvedAst, expectedType, resolvedTypes);
  for (const diagnostic of checked.diagnostics) {
    const code = diagnostic.code === "local-argument-unavailable"
      ? diagnostic.code
      : diagnostic.code === "invalid-choice-literal"
      ? "module-invalid-choice-literal"
      : diagnostic.code === "unknown-function"
        ? "module-unknown-function"
      : diagnostic.code === "function-arity-mismatch"
        ? "module-function-arity-mismatch"
        : diagnostic.code === "function-call-style-mismatch"
          ? "module-function-call-style-mismatch"
          : diagnostic.code === "unknown-function-argument"
            ? "module-unknown-function-argument"
            : diagnostic.code === "duplicate-function-argument"
              ? "module-duplicate-function-argument"
              : diagnostic.code === "missing-function-argument"
                ? "module-missing-function-argument"
          : "module-scalar-type-mismatch";
    diagnostics.push(localIssue(
      code,
      diagnostic.span,
      diagnostic.message,
      {
        expectedType: diagnostic.expectedType,
        actualType: diagnostic.actualType,
        presentation: diagnostic.presentation
      }
    ));
  }
  const type = diagnostics.length === 0 && !invalidGeometryProperty ? checked.type : null;
  const sourceOptionalMatchBindings=authoredOptionalMatchBindings(checked.typed, projectedOperands, geometryBuiltinArguments.flatMap(argument => {
    const target = argument.reference.target;
    return target?.kind === "geometryValueForBinder" && target.matchSource && argument.reference.nameSpan
      ? [{binderId:target.binderId,name:target.name,span:argument.reference.nameSpan}] : [];
  }));
  return {
    semantic: {
      ast:projectDeferredBuiltinLoopOperands(ast,loopMemberReferences), type, references: resolvedReferences, geometryProperties, optionalMembers, geometryBuiltinArguments,
      ...(loopMemberSites.length ? {loopMemberReferences:loopMemberSites} : {}),
      ...(sourceOptionalMatchBindings.length?{sourceOptionalMatchBindings}:{}),
      ...(staticNames.length ? { staticNames } : {}),
      ...(localArgumentOccurrences.size ? { localArgumentOccurrences } : {}),
      ...(earlierCallArguments && !hasDeferredSourceName && type?.kind === "number" ? { checkedBezierArgument: checked.typed } : {})
    },
    diagnostics
  };
};

const typecheckGeometryTarget = (
  reference: ModuleGeometryReferenceSemantic,
  expectedGeometryType: ModuleGeometryInterfaceType
): ScalarExpressionResolvedGeometryTarget | null => {
  if (!reference.target || (reference.resolution !== "resolved" && reference.resolution !== "deferred")) return null;
  const unwrapped = unwrapModuleGeometrySourceTarget(reference.target);
  const target = unwrapped.target;
  const pointKey = unwrapped.pointKey;
  if (target.kind === "collectionIndex") {
    const isValidLiteral = target.index.ast.kind === "numberLiteral" &&
      Number.isInteger(target.index.ast.value) &&
      target.index.ast.value >= 0 &&
      target.collectionLength !== null &&
      target.index.ast.value < target.collectionLength;
    const isTypedDynamicIndex = target.index.ast.kind !== "numberLiteral" && target.index.type?.kind === "number";
    if (
      (isValidLiteral || isTypedDynamicIndex) &&
      isModuleGeometryInterfaceAssignable(target.elementInterfaceType, expectedGeometryType)
    ) {
      return {
        kind: "geometryCollectionIndex",
        collectionValueId: target.collectionValueId,
        collectionLength: target.collectionLength,
        targetSourceOrder: target.targetSourceOrder,
        index: null,
        statementId: target.collectionValueId,
        statementIndex: target.targetSourceOrder,
        geometryType: expectedGeometryType
      };
    }
  }
  if (target.kind === "geometryCarry") {
    return {
      kind: "geometryCarry",
      bindingId: target.bindingId,
      statementId: target.statementId,
      statementIndex: target.statementIndex,
      geometryType: expectedGeometryType,
      ...(pointKey ? { pointKey } : {})
    };
  }
  if (target.kind === "parameter" || target.kind === "instanceViewMember") {
    return {
      statementId: target.definitionStatementId,
      statementIndex: -1,
      geometryType: expectedGeometryType,
      ...(pointKey ? { pointKey } : {})
    };
  }
  if (target.kind === "sourceGeometry") {
    return {
      statementId: target.statementId,
      statementIndex: target.statementIndex,
      geometryType: expectedGeometryType,
      ...(pointKey ? { pointKey } : {})
    };
  }
  if (target.kind === "geometryValue") {
    return {
      kind: "geometryValue",
      occurrence: { sourceStatementId: target.statementId, instancePath: [] },
      statementId: target.statementId,
      statementIndex: target.statementIndex,
      geometryType: expectedGeometryType,
      ...(pointKey ? { pointKey } : {})
    };
  }
  if (target.kind === "geometryValueForBinder") {
    return { kind: "geometryValueForBinder", binderId: target.binderId, statementId: target.statementId, statementIndex: target.statementIndex, geometryType: expectedGeometryType, ...(pointKey ? { pointKey } : {}) };
  }
  if (target.kind === "forGroupOccurrence") {
    return {
      kind: "forGroupOccurrence",
      templateElementId: target.statementId,
      statementId: target.statementId,
      statementIndex: target.statementIndex,
      targetSourceOrder: target.statementIndex,
      index: null,
      geometryType: expectedGeometryType,
      ...(pointKey ? { pointKey } : {})
    };
  }
  if (target.kind === "constructionInput") {
    return {
      statementId: target.ownerStatementId,
      statementIndex: target.ownerStatementIndex,
      geometryType: target.interfaceType,
      ...(pointKey ? { pointKey } : {})
    };
  }
  if (target.kind === "recordFieldValue") {
    if (target.record.kind === "recordValue") {
      return {
        statementId: target.record.statementId,
        statementIndex: target.record.statementIndex,
        geometryType: pointKey && expectedGeometryType === "point" ? "point" :
          expectedGeometryType === "path" && isDslGeometryValueType(target.valueType) &&
            isModuleGeometryInterfaceAssignable(target.valueType.kind, "path") ? "path" : isDslGeometryValueType(target.valueType)
          ? target.valueType.kind
          : expectedGeometryType,
        ...(pointKey ? { pointKey } : {})
      };
    }
    if (target.record.kind === "recordParameter") {
      return {
        statementId: target.record.definitionStatementId,
        statementIndex: -1,
        geometryType: isModuleRecordPathAliasEndpoint(reference, target, pointKey, expectedGeometryType)
          ? "point"
          : isDslGeometryValueType(target.valueType) ? target.valueType.kind : expectedGeometryType,
        ...(pointKey ? { pointKey } : {})
      };
    }
    if (target.record.kind === "recordCollectionIndex") {
      return {
        statementId: target.record.collectionValueId,
        statementIndex: target.record.targetSourceOrder,
        geometryType: pointKey && expectedGeometryType === "point" ? "point" :
          expectedGeometryType === "path" && isDslGeometryValueType(target.valueType) &&
            isModuleGeometryInterfaceAssignable(target.valueType.kind, "path") ? "path" : isDslGeometryValueType(target.valueType)
          ? target.valueType.kind
          : expectedGeometryType,
        ...(pointKey ? { pointKey } : {})
      };
    }
    if (target.record.kind === "recordValueForBinder") {
      return {
        statementId: target.record.statementId,
        statementIndex: target.record.statementIndex,
        geometryType: isDslGeometryValueType(target.valueType)
          ? target.valueType.kind
          : expectedGeometryType,
        ...(pointKey ? { pointKey } : {})
      };
    }
    if(target.record.kind==="loopMemberRecord")return null;
    return {
      statementId: target.record.instanceStatementId,
      statementIndex: target.record.instanceStatementIndex,
      geometryType: isDslGeometryValueType(target.valueType)
        ? target.valueType.kind
        : expectedGeometryType,
      ...(pointKey ? { pointKey } : {})
    };
  }
  if (target.kind === "collectionIndex") return null;
  if (target.kind !== "deferredModuleExport") return null;
  return {
    statementId: target.instanceStatementId,
    statementIndex: target.instanceStatementIndex,
    geometryType: expectedGeometryType,
    ...(pointKey ? { pointKey } : {})
  };
};

export const parseAndCheckModuleScalarExpression = ({
  raw,
  span,
  rolePostfix,
  expectedType,
  resolveReference,
  resolveCollectionIndex,
  resolveOptionalCollectionMatch,
  resolveOptionalGeometryMatch,
  withGeometryMatchBinding,
  resolveBareReference,
  resolveGeometryProperty,
  resolveLoopMember,
  resolveAuthoredGeometryProperty,
  resolveAuthoredScalarMember,
  resolveStaticName,
  canResolveAuthoredCollectionIndex,
  resolveOptionalMember,
  resolveGeometryBuiltin,
  earlierCallArguments,
  inheritedCollectionMatchBinders,
  diagnostics
}: {
  raw: string;
  span: DslSpan;
  rolePostfix?: true;
  expectedType: ScalarExpressionType | null;
  resolveReference: (reference: { name: string; span: DslSpan }) => ModuleScalarReferenceResolution;
  resolveCollectionIndex?: (reference: { name: string; span: DslSpan; recordField?: ModuleRecordFieldSourceTarget; authoredMember?: Extract<ScalarExpressionAst, { kind: "collectionIndex" }>["authoredMember"] }) => ModuleCollectionIndexReferenceResolution;
  resolveOptionalCollectionMatch?: (reference: { name: string; span: DslSpan }) => ModuleOptionalCollectionMatchResolution | null;
  resolveOptionalGeometryMatch?: (node: ScalarExpressionAst, binders:readonly ModuleScalarMatchBinder[]) => ModuleGeometryReferenceSemantic | null;
  withGeometryMatchBinding?: <T>(name: string, binderId: string, reference: ModuleGeometryReferenceSemantic, run: () => T) => T;
  resolveBareReference?: (reference: { name: string; span: DslSpan }) => ModuleScalarReferenceResolution | null;
  resolveGeometryProperty?: (reference: ModuleGeometryPropertyReferenceInput) => ModuleGeometryPropertyReferenceResolution;
  resolveLoopMember?: (access: AuthoredLoopMemberAccess) => import("./moduleSemanticTypes").LoopMemberSourceTarget | null;
  resolveAuthoredGeometryProperty?: ResolveAuthoredModuleGeometryProperty;
  resolveAuthoredScalarMember?: ResolveAuthoredScalarMember;
  resolveStaticName?: (operand: ScalarExpressionAst) => Omit<ModuleStaticNameReference, "callSpan"> | null;
  canResolveAuthoredCollectionIndex?: (member: AuthoredCollectionMember) => boolean;
  resolveOptionalMember?: (reference: ModuleOptionalMemberReferenceInput) => ModuleOptionalMemberReference;
  resolveGeometryBuiltin?: ModuleGeometryBuiltinReferenceResolver;
  earlierCallArguments?: ReadonlyMap<string, ModuleScalarExpressionSemantic>;
  inheritedCollectionMatchBinders?: readonly ModuleCollectionMatchBinder[];
  diagnostics: ModuleScalarLocalDiagnostic[];
}): ModuleScalarExpressionSemantic | null => {
  const sourceText = `${" ".repeat(span.start)}${raw}`;
  const parsed = earlierCallArguments ? parseCallLocalArgumentExpression(sourceText, span, rolePostfix)
    : parseScalarExpression(sourceText, span, { rolePostfix });
  if (!parsed.ast) {
    diagnostics.push(...parsed.diagnostics.map((item) => localIssue(item.code === "local-argument-nested-call" ? item.code : `module-${item.code}`, item.span, item.message)));
    return null;
  }
  const checked = resolveAndTypecheck({
    ast: parsed.ast,
    sourceText,
    expectedType,
    resolveReference,
    resolveCollectionIndex,
    resolveOptionalCollectionMatch,
    resolveOptionalGeometryMatch,
    withGeometryMatchBinding,
    resolveBareReference,
    resolveGeometryProperty,
    resolveLoopMember,
    resolveAuthoredGeometryProperty,
    resolveAuthoredScalarMember,
    resolveStaticName,
    canResolveAuthoredCollectionIndex,
    resolveOptionalMember,
    resolveGeometryBuiltin,
    earlierCallArguments, inheritedCollectionMatchBinders
  });
  diagnostics.push(...checked.diagnostics);
  return rolePostfix && checked.semantic ? { ...checked.semantic, authoredReferenceRoles: true } : checked.semantic;
};
