import { makeAuthoredNumericExpression } from "../geometry/numericExpressions";
import { derivedAnchor, isDerivedPointKeyForGeometryCategory, isLineEndpointPointKey, referenceAnchor } from "../model/pointAnchors";
import type { CadElement, ElementId, PointAnchor, GeometryInputTarget, GeometryValueOccurrence } from "../types/geometry";
import { resolveAnchor as resolveAnchorFromDsl, resolveEndpoint as resolveEndpointFromDsl, resolveId as resolveIdFromDsl } from "./dslReferences";
import type { DslDiagnostic, DslSpan, DslStatement } from "./dslTypes";
import type { DslGeometryResolverOverrides } from "./dslApplyArgs";
import type { MaterializedExecutionStatement, ModuleMaterialization } from "./moduleMaterialization";
import type {
  ModuleGeometryReferenceSemantic,
  ModuleGeometryReferenceSite,
  ModuleGeometrySourceTarget,
  ModulePointCoordinateSemantic,
  ModuleDefinitionSemantic,
  ResolvedModuleExport,
  ModuleScalarExpressionSemantic,
  ModuleRecordFieldValueExpressionSemantic,
  ModuleRecordValueSemantic,
  ModuleRecordSourceTarget
} from "./moduleSemanticTypes";
import {
  isModuleGeometryInterfaceAssignable,
  moduleGeometryInterfaceTypeOfElement,
  type ModuleGeometryInterfaceType
} from "./moduleGeometryInterfaces";
import { encodeIdentityTuple } from "../document/identityTuple";
import type { TypedScalarExpression } from "../scalars/typedExpressionAst";
import type { InitializerReference } from "../scalars/bindingAnalysis";
import type { RecordFieldIdentity } from "./recordSemanticAnalysis";
import { dslRequiredValueTypeOf, isDslGeometryValueType } from "./dslValueTypes";
import { recordFieldCollectionValueIdFor } from "../scalars/recordScalarLowering";
import { parseGeometryArrayExpression } from "./geometryArrayExpression";
import { parseDslAuthoredGeometryOperandReference } from "./dslReferenceTokens";

export type GeometryAlias =
  | Extract<GeometryInputTarget, { kind: "geometryCarry" }>
  | { kind: "line"; elementId: ElementId; interfaceType?: "line" | "path"; stagePath?: readonly string[] }
  | { kind: "point"; anchor: PointAnchor; coordinate?: ModulePointCoordinateSemantic; coordinatePath?: readonly string[]; stagePath?: readonly string[] }
  | { kind: "value"; occurrence: GeometryValueOccurrence; geometryType: "point" | "line"; interfaceType: "point" | "line" | "path"; pointKey?: string; stagePath?: readonly string[] }
  | { kind: "mappedValue"; occurrence: GeometryValueOccurrence; geometryType: "point" | "line"; interfaceType: "point" | "line" | "path"; source: Exclude<GeometryAlias, { kind: "collectionIndex" }>; mapValueId: string; binderId: string; executionPosition: number; pointKey?: string; stagePath?: readonly string[] }
  | { kind: "forGroupOccurrence"; templateElementId: ElementId; geometryType: "point" | "line" | "path"; targetSourceOrder: number; index: ModuleScalarExpressionSemantic | null; indexPath?: readonly string[]; templateOwnerPath?: readonly string[]; bindingInstancePath?: readonly string[]; immutableAliasOrigins?:readonly GeneratedOccurrenceImmutableAliasOrigin[]; publishedAliasBinding?:GeneratedOccurrencePublishedAliasBinding; pointKey?: string; stagePath?: readonly string[] }
  | { kind: "collectionIndex"; target: Extract<ModuleGeometrySourceTarget, { kind: "collectionIndex" }>; members: readonly GeometryAlias[]; value?: RuntimeGeometryCollectionNode };

export type RuntimeGeometryCollectionNode =
  | { kind: "none" }
  | { kind: "leaf"; aliases: readonly Exclude<GeometryAlias, { kind: "collectionIndex" }>[] }
  | { kind: "carryReference"; collectionValueId: string; geometryType: "point" | "line" | "path" }
  | {
      kind: "geometryValueMap";
      sourceValueId: string;
      scalarSource?: true;
      sourceStatementId: string;
      authoredSourceStatementId?: string;
      instancePath: readonly string[];
      binderId: string;
      geometryType: "point" | "line" | "path";
      declaredInterfaceType: "point" | "line" | "path";
      body: import("./moduleSemanticTypes").ModuleGeometryValueExpressionSemantic;
      executionPosition: number;
    }
  | { kind: "if"; condition: ModuleScalarExpressionSemantic; sourceOrder: number; sourcePath: readonly string[]; thenBranch: RuntimeGeometryCollectionNode; elseBranch: RuntimeGeometryCollectionNode }
  | { kind: "match"; sourceStatementId: string; branchPath: string; scrutinee: ModuleScalarExpressionSemantic; sourceOrder: number; sourcePath: readonly string[]; arms: readonly { label: string; binderId?: string; value: RuntimeGeometryCollectionNode }[] }
  | { kind: "coalesce"; leftBranch: RuntimeGeometryCollectionNode; rightBranch: RuntimeGeometryCollectionNode };

export type GeometryValueMapPendingTarget = {
  kind: "geometryValueMapPending";
  occurrence: GeometryValueOccurrence;
  geometryType: "point" | "line" | "path";
  source: Exclude<GeometryAlias, { kind: "collectionIndex" }>;
  mapValueId: string;
  binderId: string;
  executionPosition: number;
  declaredInterfaceType: "point" | "line" | "path";
  pointKey?: string;
  stagePath?: readonly string[];
  currentPath?: readonly string[];
};

/** Geometry consumer lowering may need to defer only the numeric index until
 * the scalar runtime has produced its typed expression. The collection and
 * its already-resolved members stay compiler-owned; runtime never reparses
 * the authored reference. */
export type GeometryInputTargetSource = {
  kind: "collectionIndex";
  target: Extract<ModuleGeometrySourceTarget, { kind: "collectionIndex" }>;
  members: readonly GeometryAlias[];
  value?: RuntimeGeometryCollectionNode;
  currentPath?: readonly string[];
};

export type ForGroupOccurrenceInputTargetSource = {
  kind: "forGroupOccurrenceSource";
  templateElementId: ElementId;
  geometryType: "point" | "line" | "path";
  targetSourceOrder: number;
  index: ModuleScalarExpressionSemantic | null;
  pointKey?: string;
  stagePath?: readonly string[];
  currentPath?: readonly string[];
  templateOwnerPath?: readonly string[];
  /** Exact authored consumer site actually selected by resolverForBody.
   * Compiler metadata only; never serialized as a geometry target. */
  authoredSite?: GeneratedOccurrenceAuthoredInputSite;
  immutableAliasOrigins?:readonly GeneratedOccurrenceImmutableAliasOrigin[];
};

/** The actual transparent alias traversal, retained only as compiler proof.
 * Each entry owns its source declaration and the backing reference it read. */
export type GeneratedOccurrencePublishedAliasBinding={
  instancePath:readonly string[];
  instanceStatementId:string;
  instanceDocumentId?:import("../document/multiDocumentPrimitives").DocumentId;
  exportedIdentity?:Extract<ResolvedModuleExport,{kind:"geometry"}>["exportedIdentity"];
};
export type GeneratedOccurrenceImmutableAliasOrigin={
  publishedBinding?:GeneratedOccurrencePublishedAliasBinding;
  occurrence:GeometryValueOccurrence;
  declaration:Extract<ModuleGeometrySourceTarget,{kind:"geometryValue"}>;
};

export type GeneratedOccurrenceAuthoredInputSite = {
  immutableAliasOrigins?:readonly GeneratedOccurrenceImmutableAliasOrigin[];
  /** Actual pre-expansion list member, only when the complete list lowers. */
  wireMember?: {parameterKey:string;index:number};
  /** Same lowering result carried through the source-order remap, not
   * reconstructed from the final overlay or from a later source read. */
  loweredTarget?:GeometryInputTarget;
  loweredParameterTargets?:readonly GeometryInputTarget[];
  statementIndex: number;
  parameterKey: string;
  span: DslSpan;
  role: ModuleGeometryReferenceSemantic["role"];
  targetStatementId: string;
  publishedTarget?: Extract<ModuleGeometrySourceTarget,{kind:"deferredModuleExport"}>;
  source: string;
};

export type GeometryCollectionInputTargetSource = {
  kind: "collectionValue";
  collectionValueId: string;
  targetSourceOrder: number;
  value: RuntimeGeometryCollectionNode;
  currentPath?: readonly string[];
  ownerPath?:readonly string[];
};

export type RuntimeGeometryInputTarget = Exclude<GeometryInputTarget, { kind: "collectionIndex" | "collectionValue" | "forGroupOccurrence" }> | GeometryInputTargetSource | GeometryCollectionInputTargetSource | ForGroupOccurrenceInputTargetSource | GeometryValueMapPendingTarget;

export type InstanceContext = {
  path: readonly string[];
  instanceStatementId: string;
  instanceDocumentId?: import("../document/multiDocumentPrimitives").DocumentId;
  definitionStatementId: string;
  definitionDocumentId?: import("../document/multiDocumentPrimitives").DocumentId;
  instance: import("./moduleSemanticTypes").ModuleInstanceSemantic;
  definition: ModuleDefinitionSemantic;
  aliases: ReadonlyMap<number, GeometryAlias>;
  siblingPathForViewArgument?: (binding: Extract<import("./moduleSemanticTypes").ModuleArgumentSemantic, { kind: "instanceView" }>) => readonly string[] | undefined;
};

export type ExportEntry = {
  exported: Extract<ResolvedModuleExport, { kind: "geometry" }>;
  alias: GeometryAlias;
};

export type ModuleGeometryPropertyRuntimeTarget =
  | { kind: "runtime"; elementId: ElementId; property: string; targetSourceOrder?: number; stagePath?: readonly string[] }
  | { kind: "carry"; bindingId: string; property: string; pointKey?: string; targetSourceOrder?: number }
  | { kind: "forGroupOccurrence"; templateElementId: ElementId; property: string; targetSourceOrder: number; index: ModuleScalarExpressionSemantic | null; indexPath?: readonly string[]; templateOwnerPath?: readonly string[]; loweredIndex?: { expression: TypedScalarExpression; references: InitializerReference[] }; pointKey?: string; stagePath?: readonly string[] }
  | { kind: "value"; occurrence: GeometryValueOccurrence; property: string; pointKey?: string; targetSourceOrder?: number; stagePath?: readonly string[] }
  | { kind: "binder"; binderId: string; property: string; pointKey?: string; targetSourceOrder?: number; stagePath?: readonly string[] }
  | { kind: "collectionIndex"; source: GeometryInputTargetSource; property: string;
      selection?: Extract<import("../scalars/typedExpressionAst").ScalarExpressionResolvedGeometryTarget,{kind:"geometryCollectionIndex"}>; pointKey?:string; targetSourceOrder?:number }
  | { kind: "expression"; expression: ModuleScalarExpressionSemantic };

export const pathKey = (path: readonly string[]) => encodeIdentityTuple(["instance", ...path]);

/** Runtime identity for a carry owned by one materialized Module instance.
 * The source carry binding remains the semantic identity; the call path is
 * the execution identity, just like Module-local scalar bindings. */
export const moduleCarryBindingIdFor = (path: readonly string[], bindingId: string) =>
  path.length === 0
    ? bindingId
    : `module-binding:${encodeIdentityTuple(["carry", ...path, bindingId])}`;

const recordTargetIdentity = (target: ModuleRecordSourceTarget): readonly string[] => {
  switch (target.kind) {
    case "loopMemberRecord":
      return [target.kind,target.source.templateStatementId,target.source.binderOwnerStatementId,String(target.source.access.binderSpan.start)];
    case "recordValue":
      return [target.kind, target.identity?.documentId ?? "", target.statementId];
    case "recordParameter":
      return [target.kind, target.definitionIdentity?.documentId ?? "", target.definitionStatementId, String(target.parameterIndex)];
    case "recordValueForBinder":
      return [target.kind, target.binderId, target.statementId, target.typeIdentity];
    case "recordCollectionIndex":
      // Expanded dynamic members share the authored selector span. Their
      // concrete selection must still identify separate field constructions.
      return [target.kind, target.collectionValueId, String(target.targetSourceOrder), String(target.index.ast.span.start), String(target.index.ast.span.end), target.typeIdentity,
        ...(target.index.ast.kind === "numberLiteral" ? [String(target.index.ast.value)] : [])];
    case "deferredModuleRecordExport":
      return [target.kind, target.instanceIdentity?.documentId ?? "", target.instanceStatementId, target.exportName, target.exportedStatementId];
  }
};

/** Synthetic occurrence identity for a geometry construction stored inside an
 * immutable record field. The source statement remains encoded in the
 * identity, while the field path keeps otherwise-colliding field values
 * distinct without inventing a drawable element identity. */
export const geometryValueOccurrenceForRecordField = (
  target: ModuleRecordSourceTarget,
  fieldPath: readonly RecordFieldIdentity[],
  instancePath: readonly string[]
): GeometryValueOccurrence => ({
  sourceStatementId: encodeIdentityTuple([
    "record-field-geometry",
    ...recordTargetIdentity(target),
    ...fieldPath.flatMap((field) => [field.recordStatementId, String(field.fieldIndex)])
  ]),
  instancePath: [...instancePath]
});

export const geometryKindOfCategory = (
  category: Extract<ResolvedModuleExport, { kind: "geometry" }>["category"],
  interfaceType: ModuleGeometryInterfaceType
): "point" | "line" | null =>
  interfaceType === "point" ? "point" : interfaceType === "line" || interfaceType === "path" ? "line" :
    category === "point" ? "point" : category === "line" || category === "path" || category === "curve" || category === "arc" ? "line" : null;

const sourceForStatement = (statement: DslStatement): string => {
  const values = statement.kind === "moduleInstance"
    ? statement.arguments.map((argument) => ({ value: argument.value, start: argument.valueSpan.start, end: argument.valueSpan.end }))
    : statement.attrs.map((attr) => ({ value: attr.value, start: attr.valueStart, end: attr.valueEnd }));
  const maxEnd = values.reduce((max, value) => Math.max(max, value.end), 0);
  const chars = new Array(Math.max(maxEnd, 1)).fill(" ");
  for (const value of values) {
    for (let index = value.start; index < value.end; index += 1) chars[index] = value.value[index - value.start] ?? " ";
  }
  return chars.join("");
};

const coordinateAnchor = (
  coordinate: ModulePointCoordinateSemantic,
  statement: DslStatement
): PointAnchor => {
  const source = sourceForStatement(statement);
  return {
    mode: "coordinate",
    x: coordinate.x ? makeAuthoredNumericExpression(source.slice(coordinate.x.ast.span.start, coordinate.x.ast.span.end)) : 0,
    y: coordinate.y ? makeAuthoredNumericExpression(source.slice(coordinate.y.ast.span.start, coordinate.y.ast.span.end)) : 0
  };
};

export const runtimeEntryForBody = (
  materialization: ModuleMaterialization,
  path: readonly string[],
  statementId: string
): MaterializedExecutionStatement | undefined => materialization.executionStatements.find((entry) =>
  entry.origin?.kind === "moduleBody" &&
  entry.origin.sourceStatementId === statementId &&
  pathKey(entry.runtimeInstancePath ?? entry.instancePath) === pathKey(path)
);

export const diagnosticForExport = (
  statement: DslStatement,
  target: Extract<ModuleGeometrySourceTarget, { kind: "deferredModuleExport" }>,
  definition: ModuleDefinitionSemantic | undefined,
  statements: readonly DslStatement[],
  exportEntry: ExportEntry | undefined
): DslDiagnostic | null => {
  const namespaceDiagnostic = diagnosticForExportNamespace(statement, target, definition, statements, exportEntry);
  if (namespaceDiagnostic || !definition) return namespaceDiagnostic;
  const exported = exportEntry?.exported ?? definition.exports.find((candidate): candidate is Extract<ResolvedModuleExport, { kind: "geometry" }> =>
    candidate.kind === "geometry" && candidate.name === target.exportName
  );
  if (!exported) return null;
  const actualInterfaceType = exported.interfaceType ?? moduleGeometryInterfaceTypeOfElement(statements[exported.exportedStatementIndex]);
  const validDerivedPoint = target.pointKey !== undefined &&
    target.expectedGeometryKind === "point" &&
    (exported.category
      ? isDerivedPointKeyForGeometryCategory(exported.category, target.pointKey)
      : actualInterfaceType !== "point" && isLineEndpointPointKey(target.pointKey));
  const typeCompatible = target.pointKey === undefined
    ? isModuleGeometryInterfaceAssignable(actualInterfaceType, target.expectedInterfaceType ?? target.expectedGeometryKind)
    : validDerivedPoint;
  if (!typeCompatible) {
    return {
      severity: "error",
      line: statement.line,
      column: target.memberSpan.start + 1,
      code: "module-geometry-type-mismatch",
      message: `module export「${target.exportName}」の型またはderived point accessorが一致しません。`,
      presentation: { key: "diagnostic.module-geometry-type-mismatch", parameters: { target: target.exportName } }
    };
  }
  return null;
};

export const diagnosticForExportNamespace = (
  statement: DslStatement,
  target: Pick<Extract<ModuleGeometrySourceTarget, { kind: "deferredModuleExport" }>, "exportName" | "memberSpan">,
  definition: ModuleDefinitionSemantic | undefined,
  statements: readonly DslStatement[],
  exportEntry: ExportEntry | undefined
): DslDiagnostic | null => {
  if (!definition) return null;
  if (!exportEntry) {
    if (definition.exports.some((candidate) => candidate.kind === "geometry" && candidate.name === target.exportName)) return null;
    const privateMember = definition.bodyStatements.some((body) =>
      statements[body.statementIndex]?.name === target.exportName
    );
    return {
      severity: "error",
      line: statement.line,
      column: target.memberSpan.start + 1,
      code: privateMember ? "module-private-member" : "module-undefined-export",
      message: privateMember
        ? `module member「${target.exportName}」はexportされていないため参照できません。`
        : `module export「${target.exportName}」が見つかりません。`,
      presentation: {
        key: `diagnostic.${privateMember ? "module-private-member" : "module-undefined-export"}`,
        parameters: { target: target.exportName }
      }
    };
  }
  return null;
};

export const lowerAliasWithPointKey = (alias: GeometryAlias, pointKey: string | undefined): GeometryAlias | undefined => {
  if (alias.kind === "collectionIndex") {
    return pointKey ? undefined : alias;
  }
  if (!pointKey) return alias;
  if (alias.kind === "geometryCarry") return { ...alias, pointKey };
  if (alias.kind === "value" || alias.kind === "mappedValue") return { ...alias, geometryType: "point", pointKey };
  if (alias.kind === "forGroupOccurrence") {
    return !alias.pointKey && alias.geometryType !== "point" && isLineEndpointPointKey(pointKey)
      ? { ...alias, geometryType: "point", pointKey }
      : undefined;
  }
  if (alias.kind !== "line") return undefined;
  return { kind: "point", anchor: { ...derivedAnchor(alias.elementId, pointKey), ...(alias.stagePath ? { stagePath: alias.stagePath } : {}) }, stagePath: alias.stagePath };
};

export const lowerAliasWithStagePath = (alias: GeometryAlias, stagePath: readonly string[] | undefined): GeometryAlias => {
  if (!stagePath) return alias;
  if (alias.kind === "point") {
    return {
      ...alias,
      stagePath,
      anchor: alias.anchor.mode === "coordinate" ? alias.anchor : { ...alias.anchor, stagePath }
    };
  }
  if (alias.kind === "collectionIndex") return alias;
  return { ...alias, stagePath };
};

export const geometryInputTargetForAlias = (alias: GeometryAlias): Exclude<GeometryInputTarget, { kind: "collectionIndex" } | { kind: "collectionValue" } | { kind: "forGroupOccurrence" }> | GeometryValueMapPendingTarget | null => {
  if (alias.kind === "geometryCarry") return { ...alias, geometryType: alias.pointKey ? "point" : alias.geometryType };
  if (alias.kind === "collectionIndex") return null;
  if (alias.kind === "line") {
    return { kind: "drawable", elementId: alias.elementId, geometryType: alias.interfaceType ?? "line", ...(alias.stagePath ? { stagePath: alias.stagePath } : {}) };
  }
  if (alias.kind === "value") {
    return {
      kind: "geometryValue",
      occurrence: alias.occurrence,
      geometryType: alias.pointKey ? "point" : alias.interfaceType === "path" ? "path" : alias.geometryType,
      ...(alias.pointKey ? { pointKey: alias.pointKey } : {}),
      ...(alias.stagePath ? { stagePath: alias.stagePath } : {})
    };
  }
  if (alias.kind === "mappedValue") {
    return {
      kind: "geometryValueMapPending",
      occurrence: alias.occurrence,
      geometryType: alias.pointKey ? "point" : alias.interfaceType === "path" ? "path" : alias.geometryType,
      source: alias.source,
      mapValueId: alias.mapValueId,
      binderId: alias.binderId,
      executionPosition: alias.executionPosition,
      declaredInterfaceType: alias.interfaceType,
      ...(alias.pointKey ? { pointKey: alias.pointKey } : {}),
      ...(alias.stagePath ? { stagePath: alias.stagePath } : {})
    };
  }
  if (alias.kind === "forGroupOccurrence") return null;
  if (alias.anchor.mode === "reference") {
    return { kind: "drawable", elementId: alias.anchor.pointId, geometryType: "point", ...(alias.stagePath ?? alias.anchor.stagePath ? { stagePath: alias.stagePath ?? alias.anchor.stagePath } : {}) };
  }
  if (alias.anchor.mode === "derived") {
    return { kind: "drawable", elementId: alias.anchor.elementId, geometryType: "point", pointKey: alias.anchor.pointKey, ...(alias.stagePath ? { stagePath: alias.stagePath } : {}) };
  }
  if (alias.anchor.mode === "geometryValue") {
    return { kind: "geometryValue", occurrence: alias.anchor.occurrence, geometryType: "point", ...(alias.anchor.pointKey ? { pointKey: alias.anchor.pointKey } : {}), ...(alias.stagePath ? { stagePath: alias.stagePath } : {}) };
  }
  return { kind: "coordinate", anchor: alias.anchor };
};

export const pointAnchorForAlias = (alias: GeometryAlias): PointAnchor | null => {
  if (alias.kind === "geometryCarry") return null;
  if (alias.kind === "collectionIndex") return null;
  if (alias.kind === "point") return alias.stagePath && alias.anchor.mode !== "coordinate"
    ? { ...alias.anchor, stagePath: alias.stagePath }
    : alias.anchor;
  if (alias.kind === "value" && alias.geometryType === "point") {
    return { mode: "geometryValue", occurrence: alias.occurrence, ...(alias.pointKey ? { pointKey: alias.pointKey } : {}), ...(alias.stagePath ? { stagePath: alias.stagePath } : {}) };
  }
  if (alias.kind === "mappedValue" && alias.geometryType === "point") {
    return { mode: "geometryValue", occurrence: alias.occurrence, ...(alias.pointKey ? { pointKey: alias.pointKey } : {}), ...(alias.stagePath ? { stagePath: alias.stagePath } : {}) };
  }
  return null;
};

export const geometryInputTargetSourceForAlias = (alias: GeometryAlias): RuntimeGeometryInputTarget | null => {
  if (alias.kind === "forGroupOccurrence") {
    return {
      kind: "forGroupOccurrenceSource",
      templateElementId: alias.templateElementId,
      geometryType: alias.geometryType,
      targetSourceOrder: alias.targetSourceOrder,
      index: alias.index,
      ...(alias.indexPath ? { currentPath: alias.indexPath } : {}),
      ...(alias.templateOwnerPath ? { templateOwnerPath: alias.templateOwnerPath } : {}),
      ...(alias.immutableAliasOrigins?.length?{immutableAliasOrigins:alias.immutableAliasOrigins}:{}),
      ...(alias.pointKey ? { pointKey: alias.pointKey } : {}),
      ...(alias.stagePath ? { stagePath: alias.stagePath } : {})
    };
  }
  if (alias.kind !== "collectionIndex") return geometryInputTargetForAlias(alias);
  return {
    kind: "collectionIndex",
    target: alias.target,
    members: alias.members,
    ...(alias.value ? { value: alias.value } : {})
  };
};

export const propertyForAlias = (
  alias: GeometryAlias,
  property: string,
  elementsById: ReadonlyMap<ElementId, CadElement>
): ModuleGeometryPropertyRuntimeTarget | undefined => {
  if (alias.kind === "geometryCarry") return {
    kind: "carry", bindingId: alias.bindingId, property, targetSourceOrder: -1,
    ...(alias.pointKey ? { pointKey: alias.pointKey } : {})
  };
  if (alias.kind === "value") {
    return {
      kind: "value",
      occurrence: alias.occurrence,
      property,
      ...(alias.pointKey ? { pointKey: alias.pointKey } : {}),
      ...(alias.stagePath ? { stagePath: alias.stagePath } : {})
    };
  }
  if (alias.kind === "mappedValue") {
    return {
      kind: "value",
      occurrence: alias.occurrence,
      property,
      ...(alias.pointKey ? { pointKey: alias.pointKey } : {}),
      ...(alias.stagePath ? { stagePath: alias.stagePath } : {})
    };
  }
  if (alias.kind === "line") {
    return {
      kind: "runtime",
      elementId: alias.elementId,
      property,
      ...(alias.stagePath ? { stagePath: alias.stagePath } : {})
    };
  }
  if (alias.kind === "collectionIndex") {
    const endpoint=/^(start|end)Point\.([xy])$/.exec(property);
    return {kind:"collectionIndex",source:{kind:"collectionIndex",target:alias.target,members:alias.members,
      ...(alias.value?{value:alias.value}:{})},property:endpoint?endpoint[2]!:property,
      ...(endpoint?{pointKey:endpoint[1]}:{})};
  }
  if (alias.kind === "forGroupOccurrence") {
    return {
      kind: "forGroupOccurrence",
      templateElementId: alias.templateElementId,
      property,
      targetSourceOrder: alias.targetSourceOrder,
      index: alias.index,
      ...(alias.indexPath ? { indexPath: alias.indexPath } : {}),
      ...(alias.templateOwnerPath ? { templateOwnerPath: alias.templateOwnerPath } : {}),
      ...(alias.pointKey ? { pointKey: alias.pointKey } : {}),
      ...(alias.stagePath ? { stagePath: alias.stagePath } : {})
    };
  }
  if (alias.coordinate && (property === "x" || property === "y")) {
    const expression = alias.coordinate[property];
    return expression ? { kind: "expression", expression } : undefined;
  }
  if (alias.anchor.mode === "reference") {
    if (property !== "x" && property !== "y") return undefined;
    const stagePath = alias.stagePath ?? alias.anchor.stagePath;
    return { kind: "runtime", elementId: alias.anchor.pointId, property, ...(stagePath ? { stagePath } : {}) };
  }
  if (alias.anchor.mode !== "derived") return undefined;
  if (property !== "x" && property !== "y") return undefined;
  const pointKey = alias.anchor.pointKey;
  const sourceElement = elementsById.get(alias.anchor.elementId);
  const intermediateIndex = pointKey.startsWith("intermediate:") && sourceElement?.type === "bezierCurve"
    ? sourceElement.intermediatePoints.findIndex((point) => point.id === pointKey.slice("intermediate:".length)) + 1
    : 0;
  const canonical = pointKey === "start"
    ? "startPoint"
    : pointKey === "end"
      ? "endPoint"
      : pointKey === "center"
        ? "centerPoint"
        : pointKey.startsWith("intermediate:") && intermediateIndex > 0
          ? `intermediatePoints[${intermediateIndex}]`
          : null;
  return canonical && !canonical.includes("NaN")
    ? {
        kind: "runtime",
        elementId: alias.anchor.elementId,
        property: `${canonical}.${property}`,
        ...((alias.stagePath ?? alias.anchor.stagePath) ? { stagePath: alias.stagePath ?? alias.anchor.stagePath } : {})
      }
    : undefined;
};

export const geometryAliasForSourceElement = (
  elementId: ElementId,
  geometryKind: "point" | "line",
  pointKey?: string
): GeometryAlias | undefined => lowerAliasWithPointKey(
  geometryKind === "point"
    ? { kind: "point", anchor: referenceAnchor(elementId) }
    : { kind: "line", elementId },
  pointKey
);

/** Exact collection products supplied by the defining source namespace. */
export type RecordCollectionLookup = (valueId: string, path: readonly string[]) => {
  value?: import("./geometryArraySemantics").DslArraySemanticValue<import("./geometryArraySemanticAnalysis").GenericArraySourceTarget>;
  path: readonly string[];
  geometryAliases?: readonly GeometryAlias[] | null;
  geometryCollection?: RuntimeGeometryCollectionNode | null;
  mappedBody?: NonNullable<ModuleDefinitionSemantic["mappedRecordCollectionBodies"]>[number];
} | undefined;

/** Canonical typed record-field traversal shared by singular and collection geometry. */
export const recordFieldValueSourceFor = (
  recordTarget: ModuleRecordSourceTarget,
  fieldPath: readonly RecordFieldIdentity[],
  currentPath: readonly string[],
  contextsByPath: ReadonlyMap<string, InstanceContext>,
  rootRecordValuesByStatementId: ReadonlyMap<string, ModuleRecordValueSemantic>,
  recordCollectionLookup?: RecordCollectionLookup
) => {
  let fieldContextPath = currentPath;
  let fieldOccurrencePath = currentPath;
  let fieldRecordTarget = recordTarget;
  let ownerFieldPath = fieldPath;
  const mapBinders = new Map<string, { target: Extract<ModuleRecordSourceTarget, { kind: "recordCollectionIndex" }>; path: readonly string[] }>();
  // Record field programs are keyed by the declaration's own semantic target.
  // A caller's earlier bare target is sufficient to locate a lexical value,
  // but never replaces the document-qualified producer identity.
  type RecordValueTarget=Extract<ModuleRecordSourceTarget,{kind:"recordValue"}>;
  const ownerTarget=(requested:RecordValueTarget,value:ModuleRecordValueSemantic):RecordValueTarget|null=>{
    if(value.value.statementId!==requested.statementId||value.value.typeIdentity!==requested.typeIdentity)return null;
    const canonical=value.target?.kind==="recordValue"&&value.target.statementId===requested.statementId
      ?value.target:undefined;
    const identity=canonical?.identity??value.identity;
    if(requested.identity&&(!identity||requested.identity.documentId!==identity.documentId||
      requested.identity.localIdentity!==identity.localIdentity))return null;
    return canonical??(identity?{...requested,identity}:requested);
  };
  const recordValueExpressionForTarget = (initialTarget: ModuleRecordSourceTarget): ModuleRecordValueSemantic["valueExpression"] | null => {
    const visited = new Set<string>();
    let nextTarget = initialTarget;
    ownerWalk: while (true) {
      const recordTarget = nextTarget;
      // Generated loop Record values resolve from the actual binder snapshot,
      // not by walking a static Module/Record owner chain.
      if (recordTarget.kind === "loopMemberRecord") return null;
      const ownerIdentity = recordTarget.kind === "recordValue"
        ? [recordTarget.statementId, recordTarget.identity?.documentId ?? "", recordTarget.identity?.localIdentity ?? ""]
        : recordTarget.kind === "recordCollectionIndex"
          ? [recordTarget.collectionValueId, recordTarget.index.ast.kind === "numberLiteral" ? String(recordTarget.index.ast.value) : "dynamic"]
          : recordTarget.kind === "recordValueForBinder" ? [recordTarget.binderId]
          : recordTarget.kind === "recordParameter" ? [recordTarget.definitionStatementId, recordTarget.definitionIdentity?.documentId ?? "", String(recordTarget.parameterIndex)]
          : [recordTarget.instanceStatementId, recordTarget.instanceIdentity?.documentId ?? "", recordTarget.exportedStatementId, recordTarget.exportedIdentity?.documentId ?? ""];
      const key = encodeIdentityTuple([pathKey(fieldContextPath), recordTarget.kind, recordTarget.typeIdentity, ...ownerIdentity]);
      if (visited.has(key)) return null;
      visited.add(key);
      if (recordTarget.kind === "recordValue") {
        for (let index = fieldContextPath.length; index >= 0; index -= 1) {
          const context = contextsByPath.get(pathKey(fieldContextPath.slice(0, index)));
          const local=context?.definition.recordValues.find(value=>ownerTarget(recordTarget,value)!==null);
          const canonical=local&&ownerTarget(recordTarget,local);
          if(local&&canonical){
            fieldContextPath=context!.path;
            fieldOccurrencePath=context!.path;
            fieldRecordTarget=canonical;
            if (local.valueExpression) return local.valueExpression;
            if (!local.target) return null;
            nextTarget = local.target;
            continue ownerWalk;
          }
        }
        fieldContextPath = [];
        fieldOccurrencePath = [];
        const rootValue = rootRecordValuesByStatementId.get(recordTarget.statementId);
        const canonical=rootValue&&ownerTarget(recordTarget,rootValue);
        if(!rootValue||!canonical)return null;
        fieldRecordTarget=canonical;
        if (rootValue.valueExpression) return rootValue.valueExpression;
        if (!rootValue.target) return null;
        nextTarget = rootValue.target;
        continue;
      }
      if (recordTarget.kind === "recordCollectionIndex") {
        fieldRecordTarget = recordTarget;
        const index = recordTarget.index.ast.kind === "numberLiteral" ? recordTarget.index.ast.value : null;
        const member = index !== null && Number.isInteger(index) && index >= 0 ? recordTarget.members?.[index] : undefined;
        if (member) { nextTarget = member; continue; }
        if (index === null || !Number.isInteger(index) || index < 0) return null;
        const collection = recordCollectionLookup?.(recordTarget.collectionValueId, fieldContextPath);
        if (!collection?.value) return null;
        fieldContextPath = collection.path;
        fieldOccurrencePath = collection.path;
        if (collection.value.kind === "alias") {
          nextTarget = { ...recordTarget, members: undefined, collectionValueId: collection.value.targetValueId };
          continue;
        }
        if (collection.value.kind === "literal") {
          const selected = collection.value.members[index]?.target;
          if (selected?.kind !== "recordValue") return null;
          nextTarget = { ...selected, typeIdentity: recordTarget.typeIdentity };
          continue;
        }
        if (collection.value.kind === "map" && collection.mappedBody) {
          mapBinders.set(collection.value.binderId, { path: collection.path, target: {
            ...recordTarget, members: undefined, collectionValueId: collection.value.sourceValueId,
            typeIdentity: collection.mappedBody.sourceTypeIdentity
          } });
          fieldRecordTarget = recordTarget;
          return collection.mappedBody.expression;
        }
        return null;
      }
      if (recordTarget.kind === "recordValueForBinder") {
        const bound = mapBinders.get(recordTarget.binderId);
        if (!bound) return null;
        fieldContextPath = bound.path;
        nextTarget = bound.target;
        continue;
      }
      if (recordTarget.kind === "deferredModuleRecordExport") {
        const child = [...contextsByPath.values()].find(context =>
          context.path.length === fieldContextPath.length + 1 &&
          fieldContextPath.every((part, index) => context.path[index] === part) &&
          context.instanceStatementId === recordTarget.instanceStatementId &&
          (!recordTarget.instanceIdentity || context.instanceDocumentId === recordTarget.instanceIdentity.documentId)
        );
        const exported = child?.definition.exports.find((candidate) =>
          candidate.kind === "record" && candidate.name === recordTarget.exportName && candidate.exportedStatementId === recordTarget.exportedStatementId
        );
        if (exported?.kind !== "record") return null;
        fieldContextPath = child!.path;
        nextTarget = exported.backingTarget;
        continue;
      }
      if (recordTarget.kind === "recordParameter") {
        const context = [...contextsByPath.values()].find((candidate) =>
          candidate.definition.statementId === recordTarget.definitionStatementId &&
          candidate.path.length <= fieldContextPath.length &&
          candidate.path.every((part, index) => fieldContextPath[index] === part)
        );
        const binding = context?.instance.parameterBindings.find((candidate) => candidate.parameterIndex === recordTarget.parameterIndex);
        if (binding?.value?.kind !== "record") return null;
        // Inline arguments resolve their inputs in the caller, while the
        // constructed field value belongs to this parameter's occurrence.
        fieldRecordTarget = recordTarget;
        fieldOccurrencePath = context!.path;
        fieldContextPath = context!.path.slice(0, -1);
        return binding.value.reference.constructor
          ? { kind: "constructor", span: binding.value.reference.span, constructor: binding.value.reference.constructor }
          : binding.value.reference.target
            ? { kind: "reference", span: binding.value.reference.span, reference: binding.value.reference }
            : null;
      }
      return null;
    }
  };
  const fieldExpressionFor = (
    initialExpression: ModuleRecordValueSemantic["valueExpression"] | ModuleRecordFieldValueExpressionSemantic | null,
    initialPath: readonly RecordFieldIdentity[]
  ): ModuleRecordFieldValueExpressionSemantic | null => {
    const seen = new Set<object>();
    let expression = initialExpression;
    let path = initialPath;
    while (expression && path.length) {
      if (seen.has(expression)) return null;
      seen.add(expression);
      if (expression.kind === "constructor") {
        const field = expression.constructor.fields.find(candidate => candidate.field.fieldIndex === path[0]!.fieldIndex);
        if (!field?.valueExpression) return null;
        if (path.length === 1) return field.valueExpression;
        if (field.valueExpression.kind !== "record") return null;
        expression = field.valueExpression.expression;
        path = path.slice(1);
        continue;
      }
      if (expression.kind === "reference" || expression.kind === "collectionIndex") {
        const target = expression.reference.target;
        expression = target ? recordValueExpressionForTarget(target) : null;
        // An inline constructor consumes a field without changing the owner.
        // A nested Record alias resolves a new producer; its nominal path is
        // the still-unconsumed path within that producer, not the enclosing
        // constructor's path. Keep the owner and relative path together.
        if (expression) ownerFieldPath = path;
        continue;
      }
      return null;
    }
    return null;
  };
  // Whole-record aliases have no independent geometry producer. Resolve the
  // owner and selected value expression together before inspecting a field.
  // In particular a control-result alias must not retain its original
  // reference expression while the occurrence has already moved to its owner.
  let recordValueExpression = recordValueExpressionForTarget(recordTarget);
  const seenOwners = new Set<object>();
  while (recordValueExpression?.kind === "reference" &&
    !recordValueExpression.reference.fieldProjection &&
    recordValueExpression.reference.target) {
    if (seenOwners.has(recordValueExpression)) {
      recordValueExpression = null;
      break;
    }
    seenOwners.add(recordValueExpression);
    recordValueExpression = recordValueExpressionForTarget(recordValueExpression.reference.target);
  }
  const expression = fieldExpressionFor(recordValueExpression, fieldPath);
  return { expression, recordValueExpression, fieldContextPath, fieldOccurrencePath, fieldRecordTarget, ownerFieldPath, mapBinders };
};

/** Runtime-publication lookup needs a semantic slot and caller identity,
 * not a fabricated source range. Parser-owned operand targets also satisfy
 * this shape unchanged. */
export type ModulePublishedGeometryLookup = Pick<Extract<ModuleGeometrySourceTarget,{kind:"deferredModuleExport"}>,
  "instanceStatementId" | "instanceIdentity" | "exportName" | "stagePath" | "pointKey">;

/** Resolve the existing public slot in the caller's immediate Module
 * occurrence. Consumers that need provenance may retain this same binding
 * instead of reconstructing the export route from its terminal geometry. */
export const boundModuleGeometryExport = (
  target: ModulePublishedGeometryLookup,
  currentPath: readonly string[],
  contextsByPath: ReadonlyMap<string, InstanceContext>,
  exportsByPath: ReadonlyMap<string, ReadonlyMap<string, ExportEntry>>,
  provenChildPath?: readonly string[]
) => {
  const matches = (context: InstanceContext) =>
    context.path.length === currentPath.length + 1 &&
    currentPath.every((part, index) => context.path[index] === part) &&
    context.instanceStatementId === target.instanceStatementId &&
    (target.instanceIdentity === undefined || context.instanceDocumentId === target.instanceIdentity.documentId);
  // An exact document-qualified caller can borrow its indexed child; retain
  // the same receipt check and never fall back to a different instance.
  const indexed = provenChildPath ? contextsByPath.get(pathKey(provenChildPath)) : undefined;
  const child = provenChildPath ? indexed && matches(indexed) ? indexed : undefined
    : [...contextsByPath.values()].find(matches);
  const entry = child && exportsByPath.get(pathKey(child.path))?.get(target.exportName);
  const alias = entry && lowerAliasWithPointKey(lowerAliasWithStagePath(entry.alias, target.stagePath), target.pointKey);
  return child && entry && alias ? { instancePath: child.path, exported: entry.exported, alias } : undefined;
};

/** Resolve the exact public alias reached by a nominal instance-view
 * parameter. Both lowering and reference provenance use this same binding
 * receipt; the producer's terminal geometry never identifies the view. */
export const boundModuleGeometryViewExport = (
  target:Extract<ModuleGeometrySourceTarget,{kind:"instanceViewMember"}>,
  currentPath:readonly string[],
  contextsByPath:ReadonlyMap<string,InstanceContext>,
  exportsByPath:ReadonlyMap<string,ReadonlyMap<string,ExportEntry>>
) => {
  for(let index=currentPath.length;index>0;index--){
    const parameterOwner=contextsByPath.get(pathKey(currentPath.slice(0,index)));
    if(!parameterOwner||parameterOwner.definitionStatementId!==target.definitionStatementId||
      (target.definitionIdentity&&target.definitionIdentity.documentId!==parameterOwner.definitionDocumentId))continue;
    const binding=parameterOwner.instance.parameterBindings.find(candidate=>candidate.parameterIndex===target.parameterIndex)?.value;
    if(binding?.kind!=="instanceView")return undefined;
    const producerPath=parameterOwner.siblingPathForViewArgument?.(binding);
    const entry=producerPath&&exportsByPath.get(pathKey(producerPath))?.get(target.exportName);
    if(!producerPath||!entry||entry.exported.sourceSlot?.blockStatementId!==target.sourceSlot.blockStatementId||
      entry.exported.sourceSlot.entryIndex!==target.sourceSlot.entryIndex)return undefined;
    const alias=lowerAliasWithPointKey(lowerAliasWithStagePath(entry.alias,target.stagePath),target.pointKey);
    return alias?{instancePath:producerPath,exported:entry.exported,alias}:undefined;
  }
  return undefined;
};

/** Read-only consumers can retain an authored immutable declaration rather
 * than the ordinary executable alias. The same semantic binding traversal
 * remains the single owner of caller, record and export resolution. */
export type ImmutableAliasPreservation = {
  state:{encountered:boolean;invalid:boolean};
  seen:ReadonlySet<string>;
};

const nextImmutableBinding=(preserve:ImmutableAliasPreservation,key:string):ImmutableAliasPreservation|undefined=>{
  if(preserve.seen.has(key)){preserve.state.invalid=true;return undefined;}
  return {state:preserve.state,seen:new Set([...preserve.seen,key])};
};

export const sourceAliasForTarget = (
  target: ModuleGeometrySourceTarget,
  currentPath: readonly string[],
  contextsByPath: ReadonlyMap<string, InstanceContext>,
  materialization: ModuleMaterialization,
  exportsByPath: ReadonlyMap<string, ReadonlyMap<string, ExportEntry>>,
  rootRecordValuesByStatementId: ReadonlyMap<string, ModuleRecordValueSemantic> = new Map(),
  recordCollectionLookup?: RecordCollectionLookup,
  preserve?:ImmutableAliasPreservation
): GeometryAlias | undefined => {
  // Only an actual inline operand value may supply a direct geometry input;
  // its program reads the selected frame, not an invented drawable alias.
  if(target.kind==="loopMemberGeometry"){
    if(!target.inlineValueId)return undefined;
    const context=currentPath.length?contextsByPath.get(pathKey(currentPath)):undefined;
    if(target.source.moduleDefinitionStatementIndex!==(context?.definition.statementIndex??null)||
      Boolean(currentPath.length)!==Boolean(context))return undefined;
    return {kind:"value",occurrence:{sourceStatementId:target.inlineValueId,instancePath:[...currentPath]},
      geometryType:target.geometryKind,interfaceType:target.interfaceType};
  }
  const carry = !preserve || target.kind==="geometryCarry" ? geometryCarrySourceForTarget(target, currentPath, contextsByPath) : undefined;
  if (carry) return {
    kind: "geometryCarry", bindingId: moduleCarryBindingIdFor(carry.instancePath, carry.bindingId),
    geometryType: carry.geometryKind, ...(carry.pointKey ? { pointKey: carry.pointKey } : {}),
    ...(carry.stagePath ? { stagePath: carry.stagePath } : {})
  };
  const aliasFromBinding=(binding:ReturnType<typeof boundModuleGeometryExport>):GeometryAlias|undefined=>{
    if(!binding){if(preserve?.seen.size)preserve.state.invalid=true;return undefined;}
    if(!preserve||!binding.exported.backingTarget){
      if(!preserve&&target.kind==="deferredModuleExport"&&binding.alias.kind==="forGroupOccurrence"){
        const child=contextsByPath.get(pathKey(binding.instancePath));
        if(child&&child.instanceStatementId===target.instanceStatementId)
          return {...binding.alias,publishedAliasBinding:{instancePath:binding.instancePath,instanceStatementId:child.instanceStatementId,
            instanceDocumentId:child.instanceDocumentId,exportedIdentity:binding.exported.exportedIdentity}};
      }
      return binding.alias;
    }
    const identity=binding.exported.exportedIdentity;
    const expected="exportedIdentity" in target?target.exportedIdentity:undefined;
    if(expected&&(!identity||expected.documentId!==identity.documentId||expected.localIdentity!==identity.localIdentity)){
      preserve.state.invalid=true;return undefined;
    }
    const next=nextImmutableBinding(preserve,JSON.stringify(["public",binding.instancePath,
      binding.exported.ownerModuleDefinitionStatementId,binding.exported.sourceSlot?.blockStatementId,
      binding.exported.sourceSlot?.entryIndex,binding.exported.name]));
    if(!next)return undefined;
    const backing=binding.exported.backingTarget;
    if(backing.kind==="geometryValue"&&(backing.statementId!==binding.exported.exportedStatementId||
      backing.statementIndex!==binding.exported.exportedStatementIndex)){
      preserve.state.invalid=true;return undefined;
    }
    const exactBacking=backing.kind==="geometryValue"&&identity?{...backing,identity}:backing;
    const alias=sourceAliasForTarget(exactBacking,binding.instancePath,contextsByPath,materialization,exportsByPath,
      rootRecordValuesByStatementId,recordCollectionLookup,next);
    return alias?lowerAliasWithPointKey(lowerAliasWithStagePath(alias,"stagePath" in target?target.stagePath:undefined),
      "pointKey" in target?target.pointKey:undefined):undefined;
  };
  if (target.kind === "instanceViewMember") {
    return aliasFromBinding(boundModuleGeometryViewExport(target,currentPath,contextsByPath,exportsByPath));
  }
  if (target.kind === "parameter") {
    for (let index = currentPath.length; index >= 0; index -= 1) {
      const context = contextsByPath.get(pathKey(currentPath.slice(0, index)));
      if (context?.definitionStatementId === target.definitionStatementId &&
          (!target.definitionIdentity || context.definitionDocumentId === target.definitionIdentity.documentId)) {
        if(preserve){
          const binding=context.instance.parameterBindings.find(candidate=>candidate.parameterIndex===target.parameterIndex);
          const reference=binding?.value?.kind==="geometry"?binding.value.reference:undefined;
          if(reference?.target){
            const next=nextImmutableBinding(preserve,JSON.stringify(["parameter",context.path,target.parameterIndex]));
            if(!next)return undefined;
            const alias=sourceAliasForTarget(reference.target,context.path.slice(0,-1),contextsByPath,materialization,exportsByPath,
              rootRecordValuesByStatementId,recordCollectionLookup,next);
            return alias?lowerAliasWithPointKey(lowerAliasWithStagePath(alias,target.stagePath),target.pointKey):undefined;
          }
        }
        const alias = context.aliases.get(target.parameterIndex);
        return alias ? lowerAliasWithPointKey(lowerAliasWithStagePath(alias, target.stagePath), target.pointKey) : undefined;
      }
    }
    return undefined;
  }
  if (target.kind === "constructionInput") {
    if (!target.sourceTarget) return undefined;
    return sourceAliasForTarget(
      target.sourceTarget,
      currentPath,
      contextsByPath,
      materialization,
      exportsByPath,
      rootRecordValuesByStatementId,
      recordCollectionLookup,
      preserve
    );
  }
  if (target.kind === "geometryValue") {
    if(preserve){
      preserve.state.encountered=true;
      const owner=target.ownerModuleDefinitionStatementId?
        [...contextsByPath.values()].filter(context=>context.definitionStatementId===target.ownerModuleDefinitionStatementId&&
          (!target.identity||context.definitionDocumentId===target.identity.documentId)&&context.path.length<=currentPath.length&&
          context.path.every((part,index)=>part===currentPath[index])):[];
      if(target.ownerModuleDefinitionStatementId?owner.length!==1:
        !!(target.identity&&materialization.rootDocumentId&&target.identity.documentId!==materialization.rootDocumentId)){
        preserve.state.invalid=true;return undefined;
      }
      return lowerAliasWithPointKey({kind:"value",occurrence:{sourceStatementId:target.statementId,instancePath:owner[0]?.path??[]},
        geometryType:target.declaredInterfaceType==="point"?"point":"line",interfaceType:target.declaredInterfaceType,
        ...(target.stagePath?{stagePath:target.stagePath}:{})},target.pointKey);
    }
    if(target.backingTarget?.kind==="loopMemberGeometry"){
      // A selected binder produces an immutable value occurrence. It is
      // never an alias for the generated owner or the lexical binder itself.
      const owner=target.ownerModuleDefinitionStatementId?[...contextsByPath.values()].filter(context=>
        context.definitionStatementId===target.ownerModuleDefinitionStatementId&&
        (!target.identity||context.definitionDocumentId===target.identity.documentId)&&
        context.path.length<=currentPath.length&&context.path.every((part,index)=>part===currentPath[index])):[];
      if(target.ownerModuleDefinitionStatementId?owner.length!==1:
        !!(target.identity&&materialization.rootDocumentId&&target.identity.documentId!==materialization.rootDocumentId))return undefined;
      return lowerAliasWithPointKey({kind:"value",occurrence:{sourceStatementId:target.statementId,instancePath:owner[0]?.path??[]},
        geometryType:target.declaredInterfaceType==="point"?"point":"line",interfaceType:target.declaredInterfaceType,
        ...(target.stagePath?{stagePath:target.stagePath}:{})},target.pointKey);
    }
    if (target.backingTarget && target.backingTarget.kind !== "collectionIndex") {
      const backing = target.backingTarget;
      const alias = sourceAliasForTarget(backing, currentPath, contextsByPath, materialization, exportsByPath, rootRecordValuesByStatementId, recordCollectionLookup, preserve);
      if (alias && alias.kind !== "collectionIndex") {
        const lowered=lowerAliasWithPointKey(lowerAliasWithStagePath(alias, target.stagePath), target.pointKey);
        if(lowered?.kind!=="forGroupOccurrence")return lowered;
        // The alias is already lowered by the canonical resolver. Keep its
        // exact declaration identity, not an inferred identical index.
        const owners=target.ownerModuleDefinitionStatementId?
          [...contextsByPath.values()].filter(context=>context.definitionStatementId===target.ownerModuleDefinitionStatementId&&
            (!target.identity||context.definitionDocumentId===target.identity.documentId)&&context.path.length<=currentPath.length&&
            context.path.every((part,index)=>part===currentPath[index])):[];
        if(target.ownerModuleDefinitionStatementId?owners.length!==1:
          !!(target.identity&&materialization.rootDocumentId&&target.identity.documentId!==materialization.rootDocumentId))return lowered;
        const occurrence={sourceStatementId:target.statementId,instancePath:owners[0]?.path??[]};
        const origins=lowered.immutableAliasOrigins??[];
        if(origins.length>=256)return lowered;
        return {...lowered,immutableAliasOrigins:[...origins,{occurrence,declaration:target,
          ...(backing.kind==="deferredModuleExport"&&lowered.publishedAliasBinding?{publishedBinding:lowered.publishedAliasBinding}:{})}]};
      }
      if (!alias) {
        // A statement-for binder is not a statically materialized geometry.
        // Its local typed alias is evaluated by the existing per-iteration
        // geometry-value program in this exact instance, so keep its occurrence.
        const context = contextsByPath.get(pathKey(currentPath));
        if (!context || backing.kind !== "geometryValueForBinder" ||
            backing.binderId !== `binding:iteration:${backing.statementId}` ||
            context.definitionStatementId !== target.ownerModuleDefinitionStatementId ||
            (target.identity && context.definitionDocumentId !== target.identity.documentId) ||
            !isModuleGeometryInterfaceAssignable(backing.sourceElementType, target.declaredInterfaceType) ||
            !context.definition.localGeometryValues.some(value => !value.exported &&
              value.statementId === target.statementId && value.statementIndex === target.statementIndex &&
              isDslGeometryValueType(value.declaredValueType) &&
              value.declaredInterfaceType === target.declaredInterfaceType &&
              value.backingTarget?.kind === "geometryValueForBinder" &&
              value.backingTarget.binderId === backing.binderId &&
              value.backingTarget.statementId === backing.statementId &&
              value.backingTarget.statementIndex === backing.statementIndex) ||
            !context.definition.bodyStatements.some(body => body.statementKind === "element" &&
              body.statementId === backing.statementId && body.statementIndex === backing.statementIndex)) return undefined;
      }
    }
    const alias: GeometryAlias = {
      kind: "value",
      occurrence: { sourceStatementId: target.statementId, instancePath: [...currentPath] },
      geometryType: target.declaredInterfaceType === "point" ? "point" : "line",
      interfaceType: target.declaredInterfaceType,
      ...(target.stagePath ? { stagePath: target.stagePath } : {})
    };
    return lowerAliasWithPointKey(alias, target.pointKey);
  }
  if (target.kind === "sourceGeometry") {
    let ownerPath: readonly string[] = [];
    for (let index = currentPath.length; index > 0; index -= 1) {
      const candidatePath = currentPath.slice(0, index);
      const context = contextsByPath.get(pathKey(candidatePath));
      if (context?.definition.bodyStatements.some((body) => body.statementId === target.statementId) &&
          (!target.identity || context.definitionDocumentId === target.identity.documentId)) {
        ownerPath = candidatePath;
        break;
      }
    }
    const rootDocumentIds = new Set(
      [
        ...(materialization.rootDocumentId ? [materialization.rootDocumentId] : []),
        ...[...contextsByPath.values()]
          .filter((context) => context.path.length === 1)
          .map((context) => context.instanceDocumentId)
      ]
    );
    if (!ownerPath.length && target.identity && !rootDocumentIds.has(target.identity.documentId)) return undefined;
    const entry = ownerPath.length
      ? runtimeEntryForBody(materialization, ownerPath, target.statementId)
      : materialization.elementIdBySourceStatementIndex.get(target.statementIndex)
        ? { runtimeElementId: materialization.elementIdBySourceStatementIndex.get(target.statementIndex)! } as MaterializedExecutionStatement
        : undefined;
    if (!entry) return undefined;
    if (target.geometryKind !== "point" && target.interfaceType === "point") return undefined;
    const interfaceType = target.interfaceType === "point" ? undefined : target.interfaceType;
    const alias = target.geometryKind === "point"
      ? { kind: "point", anchor: referenceAnchor(entry.runtimeElementId), ...(target.stagePath ? { stagePath: target.stagePath } : {}) } as const
      : { kind: "line", elementId: entry.runtimeElementId, ...(interfaceType ? { interfaceType } : {}), ...(target.stagePath ? { stagePath: target.stagePath } : {}) } as const;
    return lowerAliasWithPointKey(alias, target.pointKey);
  }
  if (target.kind === "forGroupOccurrence") {
    let ownerPath: readonly string[] = [];
    for (let index = currentPath.length; index > 0; index -= 1) {
      const candidatePath = currentPath.slice(0, index);
      const context = contextsByPath.get(pathKey(candidatePath));
      if (context?.definition.bodyStatements.some((body) => body.statementId === target.statementId) &&
          (!target.identity || context.definitionDocumentId === target.identity.documentId)) {
        ownerPath = candidatePath;
        break;
      }
    }
    const entry = ownerPath.length
      ? runtimeEntryForBody(materialization, ownerPath, target.statementId)
      : materialization.elementIdBySourceStatementIndex.get(target.statementIndex)
        ? { runtimeElementId: materialization.elementIdBySourceStatementIndex.get(target.statementIndex)! } as MaterializedExecutionStatement
        : undefined;
    if (!entry) return undefined;
    return {
      kind: "forGroupOccurrence",
      templateElementId: entry.runtimeElementId,
      geometryType: target.expectedInterfaceType ?? target.geometryKind,
      targetSourceOrder: target.statementIndex,
      index: target.index,
      indexPath: currentPath,
      templateOwnerPath: ownerPath,
      ...(target.pointKey ? { pointKey: target.pointKey } : {}),
      ...(target.stagePath ? { stagePath: target.stagePath } : {})
    };
  }
  if (target.kind === "recordFieldValue") {
    if (target.record.kind === "recordCollectionIndex" && isDslGeometryValueType(target.valueType)) {
      const indexed = target.record;
      const collection = recordCollectionLookup?.(indexed.collectionValueId, currentPath);
      const fieldTarget = (record: ModuleRecordSourceTarget, path: readonly string[]) => sourceAliasForTarget(
        { ...target, record }, path, contextsByPath, materialization, exportsByPath, rootRecordValuesByStatementId, recordCollectionLookup, preserve
      );
      const collectionValueId = recordFieldCollectionValueIdFor(indexed.collectionValueId, target.field, target.fieldPath);
      const indexTarget: Extract<ModuleGeometrySourceTarget, { kind: "collectionIndex" }> = {
        kind: "collectionIndex", collectionValueId, collectionLength: indexed.collectionLength,
        targetSourceOrder: indexed.targetSourceOrder, elementInterfaceType: target.valueType.kind,
        expectedGeometryKind: target.valueType.kind === "point" ? "point" : "line", expectedInterfaceType: target.valueType.kind,
        index: indexed.index, source: indexed.source, referenceSpan: indexed.referenceSpan, nameSpan: indexed.nameSpan
      };
      // Dynamic selection remains on the existing geometry collection-index
      // transport; static member aliases retain their defining source targets.
      if (indexed.index.ast.kind !== "numberLiteral" && indexed.collectionLength !== null) {
        const members = Array.from({ length: indexed.collectionLength }, (_, index) => fieldTarget({
          ...indexed, index: { ...indexed.index, ast: { kind: "numberLiteral", span: indexed.index.ast.span, value: index }, references: [], geometryProperties: [], geometryBuiltinArguments: [] }
        }, currentPath));
        if (members.every((member) => member !== undefined)) return { kind: "collectionIndex", target: indexTarget, members: members as GeometryAlias[] };
      }
      type CollectionValue = NonNullable<NonNullable<ReturnType<RecordCollectionLookup>>["value"]>;
      // Project canonical record leaves through the shared field resolver,
      // retaining selected collection controls and their defining Module path.
      const project = (value: CollectionValue, path: readonly string[], sourceStatementId:string, branchPath:string, binders: ReadonlyMap<string, string> = new Map(), seen: ReadonlySet<string> = new Set()): RuntimeGeometryCollectionNode | null => {
        if (value.kind === "none") return { kind: "none" };
        if (value.kind === "alias") {
          const id = binders.get(value.targetValueId) ?? value.targetValueId;
          const key = `${pathKey(path)}:${id}`;
          if (seen.has(key)) return null;
          const source = recordCollectionLookup?.(id, path);
          return source?.value ? project(source.value, source.path, id,"",binders, new Set([...seen, key])) : null;
        }
        if (value.kind === "literal") {
          const aliases = value.members.map(member => member.target.kind === "recordValue"
            ? fieldTarget({ ...member.target, typeIdentity: indexed.typeIdentity }, path) : undefined);
          return aliases.every(alias => alias && alias.kind !== "collectionIndex")
            ? { kind: "leaf", aliases: aliases as Exclude<GeometryAlias, { kind: "collectionIndex" }>[] } : null;
        }
        if (value.kind === "if" && value.condition) {
          const thenBranch = project(value.thenValue, path, sourceStatementId,branchPath+":then",binders, seen), elseBranch = project(value.elseValue, path, sourceStatementId,branchPath+":else",binders, seen);
          return thenBranch && elseBranch ? { kind: "if", condition: value.condition, sourceOrder: indexed.targetSourceOrder, sourcePath: path, thenBranch, elseBranch } : null;
        }
        if (value.kind === "coalesce") {
          const leftBranch = project(value.left, path, sourceStatementId,branchPath+":left",binders, seen), rightBranch = project(value.right, path, sourceStatementId,branchPath+":right",binders, seen);
          return leftBranch && rightBranch ? { kind: "coalesce", leftBranch, rightBranch } : null;
        }
        if (value.kind === "match" && value.scrutinee) {
          const scrutineeId = value.scrutinee.references.find(reference => reference.optionalCollectionMatch)?.optionalCollectionMatch?.collectionValueId;
          const arms = value.arms.map(arm => {
            const bindings = arm.binderId && scrutineeId ? new Map([...binders, [arm.binderId, scrutineeId]]) : binders;
            const branch = project(arm.value, path, sourceStatementId,branchPath+":arm:"+arm.label,bindings, seen);
            return branch ? { label: arm.label, binderId:arm.binderId, value: branch } : null;
          });
          return arms.every(arm => arm !== null) ? { kind: "match", sourceStatementId,branchPath,scrutinee: value.scrutinee, sourceOrder: indexed.targetSourceOrder, sourcePath: path, arms: arms as { label: string; value: RuntimeGeometryCollectionNode }[] } : null;
        }
        return null;
      };
      if (collection?.value && ["if", "match", "coalesce", "alias"].includes(collection.value.kind)) {
        const value = project(collection.value, collection.path,indexed.collectionValueId,"");
        if (value && value.kind !== "leaf") return { kind: "collectionIndex", target: indexTarget, members: [], value };
      }
    }
    const { expression, recordValueExpression, fieldContextPath: resolvedPath, fieldOccurrencePath, fieldRecordTarget, ownerFieldPath, mapBinders } =
      recordFieldValueSourceFor(target.record, target.fieldPath ?? [target.field], currentPath, contextsByPath, rootRecordValuesByStatementId, recordCollectionLookup);
    let fieldContextPath = resolvedPath;
    const fieldGeometryType=dslRequiredValueTypeOf(target.valueType);
    if (!isDslGeometryValueType(fieldGeometryType)) return undefined;
    if (!expression && (recordValueExpression?.kind === "if" || recordValueExpression?.kind === "match" || recordValueExpression?.kind === "coalesce" || recordValueExpression?.kind === "none")) {
      return lowerAliasWithPointKey({ kind: "value",
        occurrence: geometryValueOccurrenceForRecordField(fieldRecordTarget, ownerFieldPath, fieldOccurrencePath),
        geometryType: fieldGeometryType.kind === "point" ? "point" : "line", interfaceType: fieldGeometryType.kind
      }, target.pointKey);
    }
    if (!expression && fieldRecordTarget.kind === "recordCollectionIndex" && fieldRecordTarget !== target.record) {
      return sourceAliasForTarget({ ...target, record: fieldRecordTarget, fieldPath: ownerFieldPath }, fieldContextPath, contextsByPath, materialization, exportsByPath, rootRecordValuesByStatementId, recordCollectionLookup, preserve);
    }
    if (!expression) return undefined;
    if (expression.kind === "geometry") {
      if (expression.expression?.kind === "reference" && expression.expression.reference.target) {
        let geometryTarget = expression.expression.reference.target;
        if (geometryTarget.kind === "recordFieldValue" && geometryTarget.record.kind === "recordValueForBinder") {
          const bound = mapBinders.get(geometryTarget.record.binderId);
          if (bound) { geometryTarget = { ...geometryTarget, record: bound.target }; fieldContextPath = bound.path; }
        }
        const alias = sourceAliasForTarget(geometryTarget, fieldContextPath, contextsByPath, materialization, exportsByPath, rootRecordValuesByStatementId, recordCollectionLookup, preserve);
        return alias ? lowerAliasWithPointKey(alias, target.pointKey) : undefined;
      }
      if (!expression.expression) return undefined;
      return lowerAliasWithPointKey({
        kind: "value",
        occurrence: geometryValueOccurrenceForRecordField(fieldRecordTarget, ownerFieldPath, fieldOccurrencePath),
        geometryType: fieldGeometryType.kind === "point" ? "point" : "line",
        interfaceType: fieldGeometryType.kind
      }, target.pointKey);
    }
    if (expression.kind === "collection" && target.collectionIndex !== undefined && expression.value?.kind === "alias") {
      const collection = recordCollectionLookup?.(expression.value.targetValueId, fieldContextPath);
      if (collection?.geometryCollection && collection.geometryCollection.kind !== "leaf") {
        const span = expression.value.sourceSpan;
        return { kind: "collectionIndex", members: [], value: collection.geometryCollection, target: {
          kind: "collectionIndex", collectionValueId: expression.value.targetValueId, collectionLength: null, targetSourceOrder: -1,
          elementInterfaceType: fieldGeometryType.kind, expectedGeometryKind: fieldGeometryType.kind === "point" ? "point" : "line", expectedInterfaceType: fieldGeometryType.kind,
          index: { ast: { kind: "numberLiteral", span, value: target.collectionIndex }, type: { kind: "number" }, references: [], geometryProperties: [], geometryBuiltinArguments: [] },
          source: expression.value.targetValueId, referenceSpan: span, nameSpan: span, ...(target.pointKey ? { pointKey: target.pointKey } : {})
        } };
      }
      const alias = collection?.geometryAliases?.[target.collectionIndex];
      return alias ? lowerAliasWithPointKey(alias, target.pointKey) : undefined;
    }
    if (expression.kind === "collection" && target.collectionIndex !== undefined && expression.value && typeof expression.value === "object" && "kind" in expression.value && expression.value.kind === "literal") {
      const member = (expression.value as Extract<import("./geometryArraySemantics").DslArraySemanticValue<unknown>, { kind: "literal" }>).members[target.collectionIndex];
      const memberTarget = member?.target;
      if (memberTarget && typeof memberTarget === "object" && "kind" in memberTarget && typeof memberTarget.kind === "string") {
        const alias = sourceAliasForTarget(memberTarget as ModuleGeometrySourceTarget, fieldContextPath, contextsByPath, materialization, exportsByPath, rootRecordValuesByStatementId, recordCollectionLookup, preserve);
        return alias ? lowerAliasWithPointKey(alias, target.pointKey) : undefined;
      }
    }
    return undefined;
  }
  if (target.kind === "collectionIndex" || target.kind === "geometryValueForBinder") return undefined;
  if (target.kind === "geometryCarry") return undefined;
  return aliasFromBinding(boundModuleGeometryExport(target, currentPath, contextsByPath, exportsByPath));
};

export type GeometryCarrySource = Extract<ModuleGeometrySourceTarget, { kind: "geometryCarry" }> & {
  instancePath: readonly string[];
};

/** Resolve compiler-owned forwarding chains to their exact carry binding and
 * instance path. Collection aliases transport the same identity as builtins. */
export const geometryCarrySourceForTarget = (
  target: ModuleGeometrySourceTarget,
  currentPath: readonly string[],
  contextsByPath: ReadonlyMap<string, InstanceContext>
): GeometryCarrySource | undefined => {
  const visit = (
    current: ModuleGeometrySourceTarget,
    path: readonly string[],
    inherited: { pointKey?: string; stagePath?: readonly string[] },
    seen: ReadonlySet<string>
  ): GeometryCarrySource | undefined => {
    if (current.kind === "geometryCarry") {
      const pointKey = inherited.pointKey ?? current.pointKey;
      const stagePath = inherited.stagePath ?? current.stagePath;
      return {
        ...current,
        ...(pointKey ? { pointKey } : {}),
        ...(stagePath ? { stagePath } : {}),
        instancePath: path
      };
    }

    const pointKey = inherited.pointKey ?? ("pointKey" in current ? current.pointKey : undefined);
    const stagePath = inherited.stagePath ?? ("stagePath" in current ? current.stagePath : undefined);
    const nextInherited = { ...(pointKey ? { pointKey } : {}), ...(stagePath ? { stagePath } : {}) };

    if (current.kind === "geometryValue" && current.backingTarget) {
      return visit(current.backingTarget, path, nextInherited, seen);
    }
    if (current.kind === "constructionInput" && current.sourceTarget) {
      return visit(current.sourceTarget, path, nextInherited, seen);
    }
    if (current.kind === "parameter") {
      const context = contextsByPath.get(pathKey(path));
      const binding = context?.instance.parameterBindings.find(candidate => candidate.parameterIndex === current.parameterIndex);
      const target = binding?.value?.kind === "geometry" ? binding.value.reference.target : undefined;
      const key = encodeIdentityTuple(["carry-parameter", ...path, String(current.parameterIndex)]);
      return target && !seen.has(key)
        ? visit(target, path.slice(0, -1), nextInherited, new Set([...seen, key]))
        : undefined;
    }
    if (current.kind !== "deferredModuleExport") return undefined;

    const identityKey = encodeIdentityTuple([
      "module-export",
      current.instanceIdentity?.documentId ?? "",
      current.instanceStatementId,
      current.exportedIdentity?.documentId ?? "",
      current.exportedIdentity?.localIdentity ?? current.exportName
    ]);
    if (seen.has(identityKey)) return undefined;
    const child = [...contextsByPath.values()].find((context) =>
      context.path.length === path.length + 1 &&
      path.every((part, index) => context.path[index] === part) &&
      context.instanceStatementId === current.instanceStatementId &&
      (current.instanceIdentity === undefined || context.instanceDocumentId === current.instanceIdentity.documentId)
    );
    if (!child) return undefined;
    const exported = child.definition.exports.find((candidate): candidate is Extract<ResolvedModuleExport, { kind: "geometry" }> =>
      candidate.kind === "geometry" &&
      candidate.name === current.exportName &&
      (current.exportedIdentity === undefined || (
        candidate.exportedIdentity?.documentId === current.exportedIdentity.documentId &&
        candidate.exportedIdentity.localIdentity === current.exportedIdentity.localIdentity
      ))
    );
    if (!exported?.backingTarget) return undefined;
    return visit(exported.backingTarget, child.path, nextInherited, new Set([...seen, identityKey]));
  };

  return visit(target, currentPath, {}, new Set());
};

export const lowerReference = (
  reference: ModuleGeometryReferenceSemantic,
  currentPath: readonly string[],
  statement: DslStatement,
  contextsByPath: ReadonlyMap<string, InstanceContext>,
  materialization: ModuleMaterialization,
  exportsByPath: ReadonlyMap<string, ReadonlyMap<string, ExportEntry>>,
  rootRecordValuesByStatementId: ReadonlyMap<string, ModuleRecordValueSemantic> = new Map(),
  recordCollectionLookup?: RecordCollectionLookup
): GeometryAlias | undefined => {
  if (reference.coordinate) return { kind: "point", anchor: coordinateAnchor(reference.coordinate, statement), coordinate: reference.coordinate, coordinatePath: currentPath };
  if (!reference.target) return undefined;
  const base = sourceAliasForTarget(reference.target, currentPath, contextsByPath, materialization, exportsByPath, rootRecordValuesByStatementId, recordCollectionLookup);
  return base;
};

export const resolverForBody = ({
  statement,
  sites,
  currentPath,
  statementIndex,
  contextsByPath,
  materialization,
  exportsByPath,
  rootRecordValuesByStatementId,
  recordCollectionLookup,
  resolveLineReferenceTargetAt,
  resolveLineCollectionAt,
  resolvePointReferenceAt,
  stagedAuthoredMembers
}: {
  statement: DslStatement;
  stagedAuthoredMembers?: true;
  sites: readonly ModuleGeometryReferenceSite[];
  currentPath: readonly string[];
  statementIndex: number;
  contextsByPath: ReadonlyMap<string, InstanceContext>;
  materialization: ModuleMaterialization;
  exportsByPath: ReadonlyMap<string, ReadonlyMap<string, ExportEntry>>;
  rootRecordValuesByStatementId?: ReadonlyMap<string, ModuleRecordValueSemantic>;
  recordCollectionLookup?: RecordCollectionLookup;
  resolveLineCollectionAt?: (token: string, statementIndex: number, currentPath: readonly string[]) =>
    readonly ElementId[] | RuntimeGeometryInputTarget | null;
  resolveLineReferenceTargetAt?: (token: string, statementIndex: number, currentPath: readonly string[], target?: ModuleGeometrySourceTarget) => RuntimeGeometryInputTarget | null;
  resolvePointReferenceAt?: (token: string, statementIndex: number, currentPath: readonly string[], target?: ModuleGeometrySourceTarget, asInputTarget?: boolean) => PointAnchor | RuntimeGeometryInputTarget | null;
}): DslGeometryResolverOverrides => {
  const siteFor = (
    token: string, roles: readonly ModuleGeometryReferenceSemantic["role"][], sourceSpan?: DslSpan
  ) => {
    // Argument text may recur in the same statement. Prefer the exact parser
    // site across all eligible roles before legacy spelling-only fallback.
    // Synthetic operands may not have a physical site; they retain their
    // existing semantic priority and must not be used as a source-site proof.
    const candidates = roles.flatMap(role => sites.filter(site =>
      site.reference.role === role && site.reference.source.trim() === token.trim()));
    return (sourceSpan ? candidates.find(site =>
      site.span.start === sourceSpan.start && site.span.end === sourceSpan.end) : undefined) ?? candidates[0];
  };
  const occurrenceWithAuthoredSite = <T extends RuntimeGeometryInputTarget | PointAnchor | null | undefined>(
    target: T, site: ModuleGeometryReferenceSite | undefined, sourceSpan?: DslSpan
  ): T => {
    if (!target || !("kind" in target) || target.kind !== "forGroupOccurrenceSource" ||
        !sourceSpan || !site || site.runtimeOnly || !site.parameterKey ||
        site.span.start !== sourceSpan.start || site.span.end !== sourceSpan.end ||
        !site.reference.target||
        !(site.reference.target.kind==="forGroupOccurrence"&&site.reference.target.index!==null||
          site.reference.target.kind==="deferredModuleExport"||
          site.reference.target.kind==="geometryValue"&&target.immutableAliasOrigins?.length)||
        sites.filter(candidate => !candidate.runtimeOnly && candidate.span.start === sourceSpan.start &&
          candidate.span.end === sourceSpan.end).length !== 1) return target;
    const reference=site.reference.target;
    const targetStatementId=reference.kind==="forGroupOccurrence"?reference.statementId:
      materialization.originByRuntimeElementId.get(target.templateElementId)?.sourceStatementId??
      target.immutableAliasOrigins?.flatMap(origin=>origin.declaration.backingTarget?.kind==="forGroupOccurrence"?[origin.declaration.backingTarget.statementId]:[])[0];
    if(!targetStatementId)return target;
    return { ...target, authoredSite: {
      statementIndex, parameterKey: site.parameterKey, span: site.span, role: site.reference.role,
      targetStatementId, source: site.reference.source,
      ...(reference.kind==="deferredModuleExport"?{publishedTarget:reference}:{}),
      ...(target.immutableAliasOrigins?.length?{immutableAliasOrigins:target.immutableAliasOrigins}:{})
    } };
  };
  const fallback = {
    resolveId: resolveIdFromDsl,
    resolveAnchor: resolveAnchorFromDsl,
    resolveEndpoint: resolveEndpointFromDsl
  };
  return {
    resolveLineReferenceList: (token, _index, _line, _diagnostics, _currentElement, sourceSpan) => {
      if (statement.kind !== "element" || statement.type !== "symmetricCopyLine") return null;
      const parsed = parseGeometryArrayExpression(token);
      if (!parsed.expression || parsed.diagnostics.length > 0 || parsed.expression.kind !== "literal") return null;
      if (!sites.some(site => site.reference.role === "lineReferenceList" && (site.runtimeOnly || site.reference.valueType?.kind === "array"))) return null;
      if (!sourceSpan) return null;
      const targets: RuntimeGeometryInputTarget[] = [];
      for (const member of parsed.expression.members) {
        const occurrenceSpan = {
          start: sourceSpan.start + member.span.start,
          end: sourceSpan.start + member.span.end
        };
        const selected = sites.filter((site) =>
          site.reference.role === "lineReferenceList" &&
          site.span.start === occurrenceSpan.start &&
          site.span.end === occurrenceSpan.end
        );
        // An unlowered member must reach ordinary validation. Never publish
        // the rest of a list as a valid partial reflection.
        if (selected.length === 0) return null;
        for (const site of selected) {
          if (site.reference.valueType?.kind === "array") {
            const lowered = resolveLineCollectionAt?.(member.text, statementIndex, currentPath);
            if (!lowered) return null;
            if (Array.isArray(lowered)) {
              for (const elementId of lowered) targets.push({ kind: "drawable", elementId, geometryType: "line" });
            } else {
              targets.push(lowered as RuntimeGeometryInputTarget);
            }
            continue;
          }
          if (site.reference.target?.kind === "collectionIndex") {
            const indexed = resolveLineReferenceTargetAt?.(member.text, statementIndex, currentPath, site.reference.target);
            if (indexed) {
              targets.push(indexed);
              continue;
            }
          }
          const alias = lowerReference(site.reference, currentPath, statement, contextsByPath, materialization, exportsByPath, rootRecordValuesByStatementId, recordCollectionLookup);
          const target = alias ? geometryInputTargetSourceForAlias(alias) : null;
          if (!target) return null;
          targets.push(target.kind === "collectionIndex" ? { ...target, currentPath } : occurrenceWithAuthoredSite(target as RuntimeGeometryInputTarget,site,occurrenceSpan));
        }
      }
      return targets;
    },
    resolveLineReferenceTarget: (token, _parameterKey, _index, _line, _diagnostics, _currentElement, sourceSpan) => {
      const site = siteFor(token, ["lineReference", "lineReferenceList"], sourceSpan);
      const carry = site?.reference.target?.kind === "geometryCarry" ? site.reference.target : undefined;
      if (carry) {
        return {
          kind: "geometryCarry",
          bindingId: moduleCarryBindingIdFor(currentPath, carry.bindingId),
          geometryType: carry.pointKey ? "point" : carry.geometryKind,
          ...(carry.pointKey ? { pointKey: carry.pointKey } : {}),
          ...(carry.stagePath ? { stagePath: carry.stagePath } : {})
        } satisfies GeometryInputTarget;
      }
      const indexed = resolveLineReferenceTargetAt?.(token, statementIndex, currentPath, site?.reference.target ?? undefined);
      if (indexed) return occurrenceWithAuthoredSite(indexed, site, sourceSpan);
      const lowered = site && lowerReference(site.reference, currentPath, statement, contextsByPath, materialization, exportsByPath, rootRecordValuesByStatementId, recordCollectionLookup);
      const loweredTarget = lowered ? geometryInputTargetSourceForAlias(lowered) : null;
      if (loweredTarget?.kind === "collectionIndex") return { ...loweredTarget, currentPath };
      if (loweredTarget?.kind === "forGroupOccurrenceSource") return occurrenceWithAuthoredSite({ ...loweredTarget, currentPath: loweredTarget.currentPath ?? currentPath }, site, sourceSpan);
      if (loweredTarget?.kind === "geometryValueMapPending") return { ...loweredTarget, currentPath };
      if (loweredTarget?.kind === "drawable" || loweredTarget?.kind === "geometryValue") return loweredTarget;
      return null;
    },
    resolveLineEndpointTarget: (token, parameterKey, _index, _line, _diagnostics, currentElement, sourceSpan) => {
      const site = siteFor(token, ["lineEndpointReference"], sourceSpan);
      const carry = site?.reference.target?.kind === "geometryCarry" ? site.reference.target : undefined;
      if (carry) {
        return {
          kind: "geometryCarry",
          bindingId: moduleCarryBindingIdFor(currentPath, carry.bindingId),
          geometryType: carry.pointKey ? "point" : carry.geometryKind,
          ...(carry.pointKey ? { pointKey: carry.pointKey } : {}),
          ...(carry.stagePath ? { stagePath: carry.stagePath } : {})
        } satisfies GeometryInputTarget;
      }
      const indexed = resolvePointReferenceAt?.(token, statementIndex, currentPath, site?.reference.target ?? undefined);
      if (indexed && "kind" in indexed) return occurrenceWithAuthoredSite(indexed, site, sourceSpan);
      const lowered = site && lowerReference(site.reference, currentPath, statement, contextsByPath, materialization, exportsByPath, rootRecordValuesByStatementId, recordCollectionLookup);
      const loweredTarget = lowered ? geometryInputTargetSourceForAlias(lowered) : null;
      if (loweredTarget?.kind === "geometryValueMapPending") return { ...loweredTarget, currentPath };
      if (loweredTarget?.kind === "forGroupOccurrenceSource") return occurrenceWithAuthoredSite({ ...loweredTarget, currentPath: loweredTarget.currentPath ?? currentPath }, site, sourceSpan);

      if (currentElement?.type === "lineDivisionPoint" && parameterKey === "endpoint") {
        if (lowered?.kind === "point" && lowered.anchor.mode === "derived") {
          const stagePath = lowered.stagePath ?? lowered.anchor.stagePath;
          return {
            kind: "drawable",
            elementId: lowered.anchor.elementId,
            geometryType: "line",
            pointKey: lowered.anchor.pointKey,
            ...(stagePath ? { stagePath } : {})
          } satisfies GeometryInputTarget;
        }
        if (lowered?.kind === "value" && lowered.geometryType === "point" && lowered.pointKey) {
          const geometryType = lowered.interfaceType === "path"
            ? "path"
            : lowered.interfaceType === "line"
              ? "line"
              : undefined;
          if (geometryType) {
            return {
              kind: "geometryValue",
              occurrence: lowered.occurrence,
              geometryType,
              pointKey: lowered.pointKey,
              ...(lowered.stagePath ? { stagePath: lowered.stagePath } : {})
            } satisfies GeometryInputTarget;
          }
        }
      }

      if (loweredTarget?.kind === "drawable" || loweredTarget?.kind === "geometryValue") return loweredTarget;
      return null;
    },
    resolveId: (token, index, line, diagnostics, currentElement, sourceSpan) => {
      const site = siteFor(token, ["lineReference", "lineReferenceList"], sourceSpan);
      const lowered = site && lowerReference(site.reference, currentPath, statement, contextsByPath, materialization, exportsByPath, rootRecordValuesByStatementId, recordCollectionLookup);
      return lowered?.kind === "line" ? lowered.elementId : fallback.resolveId(token, index, line, diagnostics, currentElement);
    },
    resolveAnchor: (token, index, line, diagnostics, numeric, currentElement, sourceSpan) => {
      const site = siteFor(token, ["pointReference", "derivedPoint", "coordinatePoint"], sourceSpan);
      const carry = site?.reference.target?.kind === "geometryCarry" ? site.reference.target : undefined;
      if (carry) {
        return {
          kind: "geometryCarry",
          bindingId: moduleCarryBindingIdFor(currentPath, carry.bindingId),
          geometryType: carry.pointKey ? "point" : carry.geometryKind,
          ...(carry.pointKey ? { pointKey: carry.pointKey } : {}),
          ...(carry.stagePath ? { stagePath: carry.stagePath } : {})
        } satisfies GeometryInputTarget;
      }
      const materializationSource = currentElement?.type === "materializedPoint" && site?.reference.target;
      if (materializationSource) {
        const lowered = lowerReference(site.reference, currentPath, statement, contextsByPath, materialization, exportsByPath, rootRecordValuesByStatementId, recordCollectionLookup);
        const loweredTarget = lowered ? geometryInputTargetSourceForAlias(lowered) : null;
        if (loweredTarget && loweredTarget.kind !== "collectionIndex") return occurrenceWithAuthoredSite(loweredTarget, site, sourceSpan);
      }
      // A materialization source needs the selected typed geometry target,
      // not a visual point anchor that drops exact drawable identity.
      const indexed = resolvePointReferenceAt?.(token, statementIndex, currentPath, site?.reference.target ?? undefined, Boolean(materializationSource));
      if (indexed) return occurrenceWithAuthoredSite(indexed, site, sourceSpan);
      const lowered = site && lowerReference(site.reference, currentPath, statement, contextsByPath, materialization, exportsByPath, rootRecordValuesByStatementId, recordCollectionLookup);
      const loweredTarget = lowered ? geometryInputTargetSourceForAlias(lowered) : null;
      if (loweredTarget?.kind === "collectionIndex") return { ...loweredTarget, currentPath };
      if (loweredTarget?.kind === "forGroupOccurrenceSource") return occurrenceWithAuthoredSite({ ...loweredTarget, currentPath: loweredTarget.currentPath ?? currentPath }, site, sourceSpan);
      if (lowered?.kind === "point") return lowered.anchor;
      if (lowered?.kind === "value" && lowered.geometryType === "point") {
        return { mode: "geometryValue", occurrence: lowered.occurrence, ...(lowered.pointKey ? { pointKey: lowered.pointKey } : {}) };
      }
      const authored = stagedAuthoredMembers ? parseDslAuthoredGeometryOperandReference(token) : null;
      // Preserve lexical endpoints in point lists. For a public member,
      // defer only when the exact export finalizer already owns the site.
      const endpoint = authored?.postfix?.[0]?.kind === "member" && site?.reference.target?.kind !== "deferredModuleExport"
        ? null : authored;
      return fallback.resolveAnchor(token, index, line, diagnostics, numeric, currentElement, sourceSpan, endpoint);
    },
    resolveEndpoint: (token, index, line, diagnostics, currentElement, sourceSpan) => {
      const site = siteFor(token, ["lineEndpointReference"], sourceSpan);
      const lowered = site && lowerReference(site.reference, currentPath, statement, contextsByPath, materialization, exportsByPath, rootRecordValuesByStatementId, recordCollectionLookup);
      if (lowered?.kind === "point" && lowered.anchor.mode === "derived") {
        return { lineId: lowered.anchor.elementId, endpointKey: lowered.anchor.pointKey === "end" ? "end" : "start" };
      }
      if (lowered?.kind === "line") {
        const pointKey = site?.reference.target && "pointKey" in site.reference.target ? site.reference.target.pointKey : undefined;
        return { lineId: lowered.elementId, endpointKey: pointKey === "end" ? "end" : "start" };
      }
      if (lowered?.kind === "value" && lowered.geometryType === "line") {
        const pointKey = site?.reference.target && "pointKey" in site.reference.target ? site.reference.target.pointKey : undefined;
        return { lineId: token.trim(), endpointKey: pointKey === "end" ? "end" : "start" };
      }
      return fallback.resolveEndpoint(token, index, line, diagnostics, currentElement, sourceSpan, stagedAuthoredMembers);
    }
  };
};
