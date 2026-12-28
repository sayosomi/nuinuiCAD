import { isLoopLocalGeometryValue } from "./geometryCarryProgramCapture";
import { isDslGeometryValueType } from "./dslValueTypes";
import { recordFieldContentsCollectionIdentityFor, recordValueCollectionIdentityFor } from "../scalars/recordScalarLowering";
import type { ElementId, PointAnchor } from "../types/geometry";
import { isDerivedPointKeyForGeometryCategory } from "../model/pointAnchors";
import { isGeometryDeclarationCategory } from "./dslConstructions";
import type { DslDiagnostic, DslSpan, DslStatement } from "./dslTypes";
import { parseDslAuthoredGeometryOperandReference, parseDslReferenceToken, parseDslSourceReference } from "./dslReferenceTokens";
import { coordinateComponent } from "./dslParameterSpanScanner";
import { makeAuthoredNumericExpression } from "../geometry/numericExpressions";
import { parseGeometryArrayExpression } from "./geometryArrayExpression";
import { parseScalarExpression } from "../scalars/expressionParser";
import {
  parseGeometryArrayDeferredModuleExportId,
  type GeometryArraySemanticAnalysis,
  type GeometryArraySourceTarget,
  type GeometryArrayValueSemantic
} from "./geometryArraySemanticAnalysis";
import { geometryArrayTypeOfModuleParameter } from "./geometryArraySourceAnnotations";
import { inlineGeometryArrayMemberIndexDiagnostic } from "./geometryArraySemantics";
import {
  geometryArrayTypeName,
  geometryArrayTypeOfDslValueType,
  isGeometryArrayTypeAssignable,
  type GeometryArrayType
} from "./geometryArrayTypes";
import {
  isModuleGeometryInterfaceAssignable,
  moduleGeometryInterfaceTypeOf,
  moduleGeometryInterfaceTypeOfElement,
  type ModuleGeometryInterfaceType
} from "./moduleGeometryInterfaces";
import type { ModuleMaterialization } from "./moduleMaterialization";
import type { ModuleGeometryReferenceSemantic, ModuleSemanticAnalysis } from "./moduleSemanticTypes";
import { geometryArrayCoordinateAnchor, geometryArrayCoordinateSource } from "./geometryArrayCoordinate";
import type { ModuleRuntimeContext } from "./moduleRuntimeContext";
import {
  moduleCarryBindingIdFor,
  pathKey,
  sourceAliasForTarget,
  recordFieldValueSourceFor,
  type RecordCollectionLookup,
  lowerAliasWithPointKey as lowerStagePreservingAliasWithPointKey,
  pointAnchorForAlias as pointAnchorForGeometryAlias,
  geometryInputTargetForAlias,
  type GeometryInputTargetSource,
  type RuntimeGeometryInputTarget,
  type RuntimeGeometryCollectionNode,
  type GeometryCollectionInputTargetSource,
  type ExportEntry,
  type GeometryAlias,
  type InstanceContext
} from "./moduleGeometryRuntimeLowering";
import { immutableCarryCollectionValueId } from "../scalars/immutableCarryIdentity";
import {
  buildSourceLexicalNamespaceIndex,
  resolveSourceLexicalPath,
  type SourceLexicalNamespaceIndex
} from "./sourceLexicalNamespaceIndex";

export type ModuleGeometryArrayRuntimeCompilation = {
  diagnostics: readonly DslDiagnostic[];
  resolveLineReferenceList: (
    token: string,
    statementIndex: number,
    currentPath: readonly string[]
  ) => readonly ElementId[] | RuntimeGeometryInputTarget | null;
  resolvePointReferenceList: (
    token: string,
    statementIndex: number,
    currentPath: readonly string[]
  ) => readonly PointAnchor[] | RuntimeGeometryInputTarget | null;
  resolveLineReferenceTargetAt: (
    token: string,
    statementIndex: number,
    currentPath: readonly string[],
    target?: ModuleGeometryReferenceSemantic["target"]
  ) => RuntimeGeometryInputTarget | null;
  resolvePointReferenceAt: (
    token: string,
    statementIndex: number,
    currentPath: readonly string[],
    target?: ModuleGeometryReferenceSemantic["target"]
  ) => PointAnchor | RuntimeGeometryInputTarget | null;
  resolveGeometryCollectionIndexLineForValue: (
    target: Extract<ModuleGeometryReferenceSemantic["target"], { kind: "collectionIndex" }>,
    currentPath: readonly string[]
  ) => RuntimeGeometryInputTarget | null;
  resolveGeometryCollectionIndexPointForValue: (
    target: Extract<ModuleGeometryReferenceSemantic["target"], { kind: "collectionIndex" }>,
    currentPath: readonly string[]
  ) => PointAnchor | RuntimeGeometryInputTarget | null;
  acceptsDeferredLineListExport: (
    reference: ModuleGeometryReferenceSemantic,
    currentPath: readonly string[]
  ) => boolean;
  resolveGeometryArrayAliasesForValueId: (
    valueId: string,
    currentPath: readonly string[]
  ) => readonly GeometryAlias[] | null;
  resolveGeometryArrayAliasesForParameter: (
    definitionStatementId: string, parameterIndex: number, currentPath: readonly string[]
  ) => readonly GeometryAlias[] | null;
  resolveGeometryArrayCollectionForValueId: (
    valueId: string,
    currentPath: readonly string[]
  ) => RuntimeGeometryCollectionNode | null;
};

type RuntimeArrayMember = {
  interfaceType: ModuleGeometryInterfaceType;
  alias: GeometryAlias | null;
  anchor?: PointAnchor;
};

type RuntimeArrayValue = {
  type: GeometryArrayType;
  members: readonly RuntimeArrayMember[];
  collection?: RuntimeGeometryCollectionNode;
};

type RuntimeResult = {
  value: RuntimeArrayValue | null;
  actualType: GeometryArrayType | null;
  valueId?: string;
  ownerPath?:readonly string[];
  sourceOrder?: number;
};

const pointAnchorForAlias = (alias: GeometryAlias | null | undefined): PointAnchor | undefined => {
  if (!alias) return undefined;
  return pointAnchorForGeometryAlias(alias) ?? undefined;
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

const parsedSourceReference = (text: string) => {
  const parsed = parseDslSourceReference(text.trim());
  return parsed.kind === "valid" ? parsed.reference : null;
};

const referencePath = (text: string) => {
  const reference = parsedSourceReference(text);
  if (!reference || reference.property) return null;
  return parseDslReferenceToken(reference.pathText);
};

const coordinateMember = (text: string) => {
  const span = { start: 0, end: text.length };
  return coordinateComponent(text, span, "x") && coordinateComponent(text, span, "y") ? text.trim() : null;
};

const coordinateAnchor = (text: string): PointAnchor | null => {
  const span = { start: 0, end: text.length };
  const x = coordinateComponent(text, span, "x");
  const y = coordinateComponent(text, span, "y");
  if (!x || !y) return null;
  return {
    mode: "coordinate",
    x: makeAuthoredNumericExpression(text.slice(x.start, x.end)),
    y: makeAuthoredNumericExpression(text.slice(y.start, y.end))
  };
};

const isLineEndpointPointKey = (value: string) => value === "start" || value === "end";

const aliasWithPointKey = (alias: GeometryAlias | undefined, pointKey: string | null): GeometryAlias | null => {
  if (!alias) return null;
  return lowerStagePreservingAliasWithPointKey(alias, pointKey ?? undefined) ?? null;
};

const physicalSpanFor = (statement: DslStatement, span: DslSpan) => {
  const segments: { from: number; to: number }[] = [];
  let logicalStart = 0;
  for (const segment of statement.physicalSpan.segments) {
    const length = segment.to - segment.from;
    const logicalEnd = logicalStart + length;
    const from = Math.max(span.start, logicalStart);
    const to = Math.min(span.end, logicalEnd);
    if (from < to) segments.push({ from: segment.from + from - logicalStart, to: segment.from + to - logicalStart });
    logicalStart = logicalEnd + 1;
  }
  return segments.length ? { segments, sourceRevision: statement.sourceRevision } : null;
};

const runtimeDiagnostic = (
  statement: DslStatement,
  span: DslSpan,
  code: string,
  message: string,
  parameters?: Readonly<Record<string, string | number | boolean>>
): DslDiagnostic => {
  const physicalSpan = physicalSpanFor(statement, span);
  return {
    severity: "error",
    line: statement.line,
    column: span.start + 1,
    code,
    message,
    presentation: { key: `diagnostic.${code}`, ...(parameters ? { parameters } : {}) },
    logicalSpan: span,
    exactSpanOnly: true,
    ...(physicalSpan ? { physicalSpan } : {})
  };
};

const parameterValueId = (definitionStatementId: string, parameterIndex: number) =>
  `${definitionStatementId}:parameter:${parameterIndex}`;

const parameterSlotFromValueId = (
  analysis: GeometryArraySemanticAnalysis,
  valueId: string
) => analysis.moduleParameters.find((parameter) => parameterValueId(parameter.definitionStatementId, parameter.parameterIndex) === valueId) ?? null;

export const buildModuleGeometryArrayRuntime = ({
  statements,
  stableStatementIdByIndex,
  moduleSemanticAnalysis,
  moduleMaterialization,
  contextsByPath,
  exportsByPath,
  moduleRuntimeContext,
  sourceNamespace,
  rootRecordValuesByStatementId = moduleSemanticAnalysis.rootRecordValuesByStatementId,
  recordCollectionLookup
}: {
  statements: readonly DslStatement[];
  stableStatementIdByIndex: ReadonlyMap<number, string>;
  moduleSemanticAnalysis: ModuleSemanticAnalysis;
  moduleMaterialization: ModuleMaterialization;
  contextsByPath: ReadonlyMap<string, InstanceContext>;
  exportsByPath: ReadonlyMap<string, ReadonlyMap<string, ExportEntry>>;
  moduleRuntimeContext?: ModuleRuntimeContext;
  sourceNamespace?: SourceLexicalNamespaceIndex;
  rootRecordValuesByStatementId?: ReadonlyMap<string, import("./moduleSemanticTypes").ModuleRecordValueSemantic>;
  recordCollectionLookup?: RecordCollectionLookup;
}): ModuleGeometryArrayRuntimeCompilation => {
  type RuntimeSource = {
    documentId: string;
    statements: readonly DslStatement[];
    stableStatementIdByIndex: ReadonlyMap<number, string>;
    sourceNamespace: SourceLexicalNamespaceIndex;
    moduleSemanticAnalysis: ModuleSemanticAnalysis;
    analysis: GeometryArraySemanticAnalysis | null;
  };
  const rootSource: RuntimeSource = {
    documentId: moduleRuntimeContext?.rootDocumentId ?? "root",
    statements,
    stableStatementIdByIndex,
    sourceNamespace: sourceNamespace
      ?? moduleRuntimeContext?.documentFor(moduleRuntimeContext.rootDocumentId)?.sourceLexicalNamespace
      ?? buildSourceLexicalNamespaceIndex(statements, stableStatementIdByIndex),
    moduleSemanticAnalysis,
    analysis: null
  };
  rootSource.analysis = rootSource.sourceNamespace.geometryArraySemanticAnalysis;
  const sourceForDocument = (documentId: string | undefined): RuntimeSource => {
    if (!moduleRuntimeContext || !documentId || documentId === moduleRuntimeContext.rootDocumentId) return rootSource;
    const document = moduleRuntimeContext.documentFor(documentId as import("../document/multiDocumentPrimitives").DocumentId);
    if (!document) return rootSource;
    return {
      documentId: document.documentId,
      statements: document.statements,
      stableStatementIdByIndex: document.statementIdByStatementIndex,
      sourceNamespace: document.sourceLexicalNamespace,
      moduleSemanticAnalysis: document.moduleSemanticAnalysis,
      analysis: document.sourceLexicalNamespace.geometryArraySemanticAnalysis
    };
  };
  const sourceForPath = (path: readonly string[]): RuntimeSource => {
    for (let length = path.length; length > 0; length -= 1) {
      const context = contextsByPath.get(pathKey(path.slice(0, length)));
      if (context?.definitionDocumentId) return sourceForDocument(context.definitionDocumentId);
    }
    return rootSource;
  };
  const coordinateArrayMember = (
    target: { source: string; operandValueId?: string }, path: readonly string[]
  ): RuntimeArrayMember => {
    const anchor = geometryArrayCoordinateAnchor(target, path);
    if (anchor?.mode === "geometryValue") {
      const alias: GeometryAlias = {
        kind: "value", occurrence: anchor.occurrence,
        geometryType: "point", interfaceType: "point"
      };
      return { interfaceType: "point", alias, anchor };
    }
    return { interfaceType: "point", alias: null, anchor: anchor ?? undefined };
  };
  const diagnostics: DslDiagnostic[] = [];
  const diagnosticKeys = new Set<string>();

  const addDiagnostic = (diagnostic: DslDiagnostic) => {
    const physicalStart = diagnostic.physicalSpan?.segments[0]?.from ?? -1;
    const key = `${diagnostic.code ?? diagnostic.message}:${physicalStart}:${diagnostic.column}`;
    if (diagnosticKeys.has(key)) return;
    diagnosticKeys.add(key);
    diagnostics.push(diagnostic);
  };

  const hasForeignArrayAnalysis = Boolean(moduleRuntimeContext && [...moduleRuntimeContext.documentsById.values()]
    .some((document) => document.documentId !== moduleRuntimeContext.rootDocumentId && document.sourceLexicalNamespace.geometryArraySemanticAnalysis));
  if (!rootSource.analysis && !hasForeignArrayAnalysis) {
    return {
      diagnostics,
      resolveLineReferenceList: () => null,
      resolvePointReferenceList: () => null,
      resolveLineReferenceTargetAt: () => null,
      resolvePointReferenceAt: () => null,
      resolveGeometryCollectionIndexLineForValue: () => null,
      resolveGeometryCollectionIndexPointForValue: () => null,
      acceptsDeferredLineListExport: () => false,
      resolveGeometryArrayAliasesForValueId: () => null,
      resolveGeometryArrayAliasesForParameter: () => null,
      resolveGeometryArrayCollectionForValueId: () => null
    };
  }
  const arrayExportsByDocument = new Map<string, Map<string, Map<string, GeometryArrayValueSemantic>>>();
  const arrayExportsForSource = (source: RuntimeSource) => {
    const existing = arrayExportsByDocument.get(source.documentId);
    if (existing) return existing;
    const exportsByDefinition = new Map<string, Map<string, GeometryArrayValueSemantic>>();
    for (const definition of source.moduleSemanticAnalysis.definitions) {
      if (!definition.sourceExportEntries) continue;
      const exports = new Map<string, GeometryArrayValueSemantic>();
      for (const entry of definition.exports) {
        if (entry.kind !== "collection" || !entry.sourceSlot) continue;
        const value = source.analysis?.valuesByStatementId.get(entry.exportedStatementId);
        if (value?.ownerModuleDefinitionStatementIndex !== definition.statementIndex ||
            value.statementIndex !== entry.exportedStatementIndex) continue;
        exports.set(entry.name, value);
      }
      exportsByDefinition.set(definition.statementId, exports);
    }
    arrayExportsByDocument.set(source.documentId, exportsByDefinition);
    return exportsByDefinition;
  };

  const contextForDefinition = (currentPath: readonly string[], definitionStatementId: string): InstanceContext | null => {
    for (let length = currentPath.length; length > 0; length -= 1) {
      const context = contextsByPath.get(pathKey(currentPath.slice(0, length)));
      if (context?.definitionStatementId === definitionStatementId) return context;
    }
    return null;
  };

  const childContextFor = (currentPath: readonly string[], instanceStatementId: string) => [...contextsByPath.values()].find((context) =>
    context.path.length === currentPath.length + 1 &&
    currentPath.every((part, index) => context.path[index] === part) &&
    context.instanceStatementId === instanceStatementId
  );

  const arrayExportSemantic = (currentPath: readonly string[], instanceStatementId: string, exportName: string) => {
    const childContext = childContextFor(currentPath, instanceStatementId);
    if (!childContext) return null;
    const childPath = childContext.path;
    const childSource = sourceForDocument(childContext.definitionDocumentId);
    const exported = arrayExportsForSource(childSource).get(childContext.definitionStatementId)?.get(exportName) ?? null;
    return exported ? { childPath, childContext, exported } : null;
  };

  const singularTargetFor = (target: GeometryArraySourceTarget, currentPath: readonly string[]) => {
    if (target.kind === "geometryCarry") return {
      kind: "geometryCarry" as const, bindingId: target.bindingId, statementId: target.statementId,
      statementIndex: target.statementIndex, geometryKind: target.interfaceType,
      ...(target.pointKey ? { pointKey: target.pointKey } : {})
    };
    if (target.kind === "deferredModuleExport") {
      return {
        kind: "deferredModuleExport" as const,
        instanceStatementId: target.instanceStatementId,
        instanceStatementIndex: target.instanceStatementIndex,
        instanceName: target.instanceName,
        exportName: target.exportName,
        expectedGeometryKind: target.interfaceType === "point" ? "point" as const : "line" as const,
        expectedInterfaceType: target.interfaceType,
        referenceSpan: target.referenceSpan,
        instanceSpan: target.instanceSpan,
        memberSpan: target.memberSpan,
        ...(target.pointKey ? { pointKey: target.pointKey } : {}),
        ...(target.stagePath ? { stagePath: target.stagePath } : {})
      };
    }
    if (target.kind === "moduleParameter") {
      return {
        kind: "parameter" as const,
        definitionStatementId: target.definitionStatementId,
        parameterIndex: target.parameterIndex,
        geometryKind: target.interfaceType === "point" ? "point" as const : "line" as const,
        ...(target.pointKey ? { pointKey: target.pointKey } : {}),
        ...(target.stagePath ? { stagePath: target.stagePath } : {})
      };
    }
    if (target.kind === "geometryValue") {
      return {
        kind: "geometryValue" as const,
        statementId: target.statementId,
        statementIndex: target.statementIndex,
        declaredInterfaceType: target.interfaceType,
        backingTarget: null,
        ...(target.pointKey ? { pointKey: target.pointKey } : {}),
        ...(target.stagePath ? { stagePath: target.stagePath } : {})
      };
    }
    if (target.kind !== "geometry") return null;
    const statement = sourceForPath(currentPath).statements[target.statementIndex];
    if (statement?.kind !== "element" || !isGeometryDeclarationCategory(statement.category)) return null;
    return {
      kind: "sourceGeometry" as const,
      statementId: target.statementId,
      statementIndex: target.statementIndex,
      category: statement.category,
      geometryKind: target.interfaceType === "point" ? "point" as const : "line" as const,
      interfaceType: target.interfaceType,
      ...(target.pointKey ? { pointKey: target.pointKey } : {}),
      ...(target.stagePath ? { stagePath: target.stagePath } : {})
    };
  };

  const sourceValueCache = new Map<string, RuntimeArrayValue | null>();
  const parameterValueCache = new Map<string, RuntimeArrayValue | null>();
  const cacheKey = (path: readonly string[], id: string) => `${pathKey(path)}:${id}`;

  const collectionNodeForValue = (value: RuntimeArrayValue): RuntimeGeometryCollectionNode | null => {
    if (value.collection) return value.collection;
    const aliases = aliasesFor(value);
    return aliases ? { kind: "leaf", aliases } : null;
  };

  const lowerArrayExport = (
    currentPath: readonly string[],
    instanceStatementId: string,
    exportName: string,
    visited: ReadonlySet<string>
  ): RuntimeResult => {
    const entry = arrayExportSemantic(currentPath, instanceStatementId, exportName);
    if (!entry) return { value: null, actualType: null };
    return {
      value: lowerSemantic(entry.exported, entry.childPath, visited),
      actualType: entry.exported.type,
      valueId: entry.exported.statementId,
      ownerPath:entry.childPath,
      sourceOrder: entry.exported.statementIndex
    };
  };

  const lowerParameter = (
    currentPath: readonly string[],
    definitionStatementId: string,
    parameterIndex: number,
    visited: ReadonlySet<string>
  ): RuntimeArrayValue | null => {
    const context = contextForDefinition(currentPath, definitionStatementId);
    if (!context) return null;
    const key = cacheKey(context.path, parameterValueId(definitionStatementId, parameterIndex));
    if (parameterValueCache.has(key)) return parameterValueCache.get(key) ?? null;
    const instanceSource = sourceForDocument(context.instanceDocumentId);
    const definitionSource = sourceForPath(context.path);
    const instance = instanceSource.moduleSemanticAnalysis.instancesByStatementId.get(context.instanceStatementId);
    const binding = instance?.parameterBindings.find((candidate) => candidate.parameterIndex === parameterIndex);
    const parameter = definitionSource.analysis?.moduleParametersBySlot.get(`${definitionStatementId}:${parameterIndex}`);
    if (!instance || !binding || !parameter || binding.argumentIndex === null || binding.state === "omitted") {
      parameterValueCache.set(key, null);
      return null;
    }
    if (binding.value?.kind === "none") {
      const value: RuntimeArrayValue = {
        type: parameter.type,
        members: [],
        collection: { kind: "none" }
      };
      parameterValueCache.set(key, value);
      return value;
    }
    const statement = instanceSource.statements[instance.statementIndex];
    if (statement?.kind !== "moduleInstance") {
      parameterValueCache.set(key, null);
      return null;
    }
    const argument = statement.arguments[binding.argumentIndex];
    if (!argument) {
      parameterValueCache.set(key, null);
      return null;
    }
    const authoredRoles = instanceSource.moduleSemanticAnalysis.stagedRootScalarReferenceRoles;
    const parsed = parseGeometryArrayExpression(argument.value, undefined, authoredRoles);
    for (const issue of parsed.diagnostics) {
      addDiagnostic(runtimeDiagnostic(
        statement,
        { start: argument.valueSpan.start + issue.span.start, end: argument.valueSpan.start + issue.span.end },
        issue.code,
        issue.message
      ));
    }
    if (!parsed.expression || parsed.diagnostics.length) {
      parameterValueCache.set(key, null);
      return null;
    }

    const callerPath = context.path.slice(0, -1);
    let value: RuntimeArrayValue | null = null;
    if (parsed.expression.kind === "reference") {
      const resolved = resolveWholeReference(argument.value, instance.statementIndex, callerPath, visited);
      if (resolved.actualType && !isGeometryArrayTypeAssignable(resolved.actualType, parameter.type)) {
        addDiagnostic(runtimeDiagnostic(
          statement,
          argument.valueSpan,
          "geometry-array-assignability-mismatch",
          `geometry array argument「${parameter.name}」の型が一致しません。`,
          { actual: resolved.actualType ? geometryArrayTypeName(resolved.actualType) : "unknown", expected: geometryArrayTypeName(parameter.type) }
        ));
      } else if (resolved.value) {
        value = {
          type: parameter.type,
          members: resolved.value.members,
          ...(resolved.value.collection ? { collection: resolved.value.collection } : {})
        };
      }
    } else if (parsed.expression.kind === "literal") {
      const members: RuntimeArrayMember[] = [];
      for (const member of parsed.expression.members) {
        const span = { start: argument.valueSpan.start + member.span.start, end: argument.valueSpan.start + member.span.end };
        const coordinate = coordinateMember(member.text);
        if (coordinate) {
          const actual: GeometryArrayType = { kind: "geometryArray", elementType: "point" };
          if (!isGeometryArrayTypeAssignable(actual, parameter.type)) {
          addDiagnostic(runtimeDiagnostic(
            statement,
            span,
            "geometry-array-member-type-mismatch",
            `geometry array argument「${parameter.name}」に point を渡せません。`,
            { member: member.text, expected: geometryArrayTypeName(parameter.type), actual: "point" }
          ));
          } else members.push(coordinateArrayMember(geometryArrayCoordinateSource(coordinate, instance.statementId, span.start)!, callerPath));
          continue;
        }
        const authoredReference = authoredRoles ? parseDslAuthoredGeometryOperandReference(member.text) : null;
        const firstPostfix = authoredReference?.postfix?.[0];
        const authoredMember = firstPostfix?.kind === "member" ? firstPostfix : null;
        const lexical = authoredReference ? null : parsedSourceReference(member.text);
        const sourceReference = authoredReference ?? (authoredRoles && lexical?.property ? null : lexical);
        if (!sourceReference) {
          addDiagnostic(runtimeDiagnostic(statement, span, "geometry-array-invalid-member", "geometry array member は geometry reference または coordinate point で指定してください。"));
          continue;
        }
        const unsupportedIndex = authoredRoles && inlineGeometryArrayMemberIndexDiagnostic(sourceReference, span.start);
        if (unsupportedIndex) {
          addDiagnostic(runtimeDiagnostic(statement, unsupportedIndex.span, unsupportedIndex.code, unsupportedIndex.message));
          continue;
        }
        const path = parseDslReferenceToken(sourceReference.pathText);
        if (path.segments.length === 0) {
          addDiagnostic(runtimeDiagnostic(statement, span, "geometry-array-invalid-member", "geometry array member の参照が不正です。"));
          continue;
        }
        const propertyMembers = sourceReference.property?.split(".") ?? [];
        const stageSelectionFor = (targetStatementIndex: number, targetStatementId: string) => {
          const selection = instanceSource.analysis?.resolveGeometryStageSelection?.({
                statementIndex: targetStatementIndex,
                useStatementIndex: instance.statementIndex,
                statementId: targetStatementId,
                members: propertyMembers
              }) ?? null;
          return propertyMembers.length === 0 && selection?.stagePath.length === 1 && selection.stagePath[0] === "final" ? null : selection;
        };
        const propertyPathFor = (selection: ReturnType<NonNullable<GeometryArraySemanticAnalysis["resolveGeometryStageSelection"]>> | null) =>
          selection?.propertyPath ?? propertyMembers;
        const pointKeyFor = (propertyPath: readonly string[]) =>
          propertyPath.length === 1 && isLineEndpointPointKey(propertyPath[0]!) ? propertyPath[0] : null;
        const invalidPropertyFor = (propertyPath: readonly string[]) => propertyPath.length > 0 && pointKeyFor(propertyPath) === null;

        const ownerIndex = moduleOwnerIndexOf(instanceSource.statements, instance.statementIndex);
        if (path.segments.length === 1 && !path.absolute && ownerIndex !== null) {
          const owner = instanceSource.statements[ownerIndex];
          if (owner?.kind === "moduleDefinition") {
            const parameterIndexInOwner = owner.parameters.findIndex((candidate) => candidate.name === path.segments[0]);
            if (parameterIndexInOwner >= 0) {
              const ownerParameter = owner.parameters[parameterIndexInOwner]!;
              const nestedArray = geometryArrayTypeOfModuleParameter(ownerParameter);
              if (nestedArray) {
                addDiagnostic(runtimeDiagnostic(statement, span, "geometry-array-nested-array", "geometry array を literal member として入れ子にすることはできません。"));
                continue;
              }
              const interfaceType = moduleGeometryInterfaceTypeOf(ownerParameter.type);
              const ownerDefinitionId = instanceSource.stableStatementIdByIndex.get(ownerIndex);
              if (interfaceType && ownerDefinitionId) {
                if (authoredMember) {
                  const memberSpan = { start: span.start + authoredMember.nameRange.start, end: span.start + authoredMember.nameRange.end };
                  addDiagnostic(runtimeDiagnostic(statement, memberSpan, "geometry-array-invalid-member",
                    "geometry parameter に . member は指定できません。"));
                  continue;
                }
                const stageSelection = stageSelectionFor(ownerIndex, ownerDefinitionId);
                const propertyPath = propertyPathFor(stageSelection);
                const pointKey = pointKeyFor(propertyPath);
                if (invalidPropertyFor(propertyPath)) {
                  addDiagnostic(runtimeDiagnostic(
                    statement,
                    span,
                    "geometry-array-member-type-mismatch",
                    `geometry parameter「${path.segments[0]}」の property「${propertyPath.join(".")}」を解決できません。`,
                    { member: member.text, expected: "point[] または geometry stage", actual: `${interfaceType}.${propertyPath.join(".")}` }
                  ));
                  continue;
                }
                if (pointKey && interfaceType === "point") {
                  addDiagnostic(runtimeDiagnostic(
                    statement,
                    span,
                    "geometry-array-member-type-mismatch",
                    `geometry parameter「${path.segments[0]}」の derived point「${pointKey}」を point[] member として解決できません。`,
                    { member: member.text, expected: "point[]", actual: `derived point ${pointKey}` }
                  ));
                  continue;
                }
                const memberInterfaceType: ModuleGeometryInterfaceType = pointKey ? "point" : interfaceType;
                const actual: GeometryArrayType = { kind: "geometryArray", elementType: memberInterfaceType };
                if (!isGeometryArrayTypeAssignable(actual, parameter.type)) {
                  addDiagnostic(runtimeDiagnostic(
                    statement,
                    span,
                    "geometry-array-member-type-mismatch",
                    `geometry array argument「${parameter.name}」の member 型が一致しません。`,
                    { member: member.text, expected: geometryArrayTypeName(parameter.type), actual: geometryArrayTypeName(actual) }
                  ));
                  continue;
                }
                const baseAlias = sourceAliasForTarget({
                  kind: "parameter",
                  definitionStatementId: ownerDefinitionId,
                  parameterIndex: parameterIndexInOwner,
                  geometryKind: interfaceType === "point" ? "point" : "line",
                  ...(stageSelection ? { stagePath: stageSelection.stagePath } : {})
                }, callerPath, contextsByPath, moduleMaterialization, exportsByPath);
                const alias = aliasWithPointKey(baseAlias, pointKey);
                members.push({
                  interfaceType: memberInterfaceType,
                  alias,
                  ...(pointAnchorForAlias(alias) ? { anchor: pointAnchorForAlias(alias) } : {})
                });
                continue;
              }
            }
          }
        }

        const lookup = resolveSourceLexicalPath(instanceSource.sourceNamespace, instance.statementIndex, path,
          authoredRoles ? { authoredRolePath: true } : {});
        const instanceOwner = (lookup.kind === "resolved" || lookup.kind === "invalidTraversal") &&
          lookup.declaration.kind === "moduleInstance" ? lookup.declaration : null;
        const exportName = authoredMember && lookup.kind === "resolved" ? authoredMember.name
          : !authoredRoles && lookup.kind === "invalidTraversal" && path.segments.length === 2 ? path.segments[1]! : null;
        if (lookup.kind === "resolved" && !authoredMember) {
          const declaration = lookup.declaration.statement;
          if (declaration.kind === "typedDeclaration" && isDslGeometryValueType(declaration.valueType)) {
            const interfaceType = declaration.valueType.kind;
            const pointKey = sourceReference.property;
            const actualType = pointKey ? "point" : interfaceType;
            if ((pointKey && (interfaceType === "point" || (pointKey !== "start" && pointKey !== "end"))) ||
                !isGeometryArrayTypeAssignable({ kind: "geometryArray", elementType: actualType }, parameter.type)) {
              addDiagnostic(runtimeDiagnostic(statement, span, "geometry-array-member-type-mismatch",
                `geometry array argument「${parameter.name}」の member 型が一致しません。`,
                { member: member.text, expected: geometryArrayTypeName(parameter.type), actual: `${interfaceType}${pointKey ? `.${pointKey}` : ""}` }));
              continue;
            }
            const baseAlias = sourceAliasForTarget({
              kind: "geometryValue", statementId: lookup.declaration.statementId,
              statementIndex: lookup.declaration.statementIndex, declaredInterfaceType: interfaceType, backingTarget: null
            }, callerPath, contextsByPath, moduleMaterialization, exportsByPath);
            const alias = aliasWithPointKey(baseAlias, pointKey ?? null);
            members.push({ interfaceType: actualType, alias,
              ...(pointAnchorForAlias(alias) ? { anchor: pointAnchorForAlias(alias) } : {}) });
            continue;
          }
          const interfaceType = moduleGeometryInterfaceTypeOfElement(lookup.declaration.statement);
          if (!interfaceType) {
            addDiagnostic(runtimeDiagnostic(
              statement,
              span,
              "geometry-array-member-not-geometry",
              `参照先「${member.text}」は geometry value ではありません。`,
              { member: member.text }
            ));
            continue;
          }
          const sourceStatement = lookup.declaration.statement;
          if (sourceStatement.kind !== "element" || !isGeometryDeclarationCategory(sourceStatement.category)) continue;
          const stageSelection = stageSelectionFor(lookup.declaration.statementIndex, lookup.declaration.statementId);
          const propertyPath = propertyPathFor(stageSelection);
          const pointKey = pointKeyFor(propertyPath);
          if (invalidPropertyFor(propertyPath)) {
            addDiagnostic(runtimeDiagnostic(
              statement,
              span,
              "geometry-array-member-type-mismatch",
              `geometry array member property「${propertyPath.join(".")}」を解決できません。`,
              { member: member.text, expected: "point[] または geometry stage", actual: propertyPath.join(".") }
            ));
            continue;
          }
          if (pointKey && !isDerivedPointKeyForGeometryCategory(sourceStatement.category, pointKey)) {
            addDiagnostic(runtimeDiagnostic(
              statement,
              span,
              "geometry-array-member-type-mismatch",
              `derived point「${pointKey}」を参照先「${sourceReference.pathText}」から解決できません。`,
              { member: member.text, expected: "point[]", actual: `derived point ${pointKey}` }
            ));
            continue;
          }
          const memberInterfaceType: ModuleGeometryInterfaceType = pointKey ? "point" : interfaceType;
          const actual: GeometryArrayType = { kind: "geometryArray", elementType: memberInterfaceType };
          if (!isGeometryArrayTypeAssignable(actual, parameter.type)) {
            addDiagnostic(runtimeDiagnostic(
              statement,
              span,
              "geometry-array-member-type-mismatch",
              `geometry array argument「${parameter.name}」の member 型が一致しません。`,
              { member: member.text, expected: geometryArrayTypeName(parameter.type), actual: geometryArrayTypeName(actual) }
            ));
            continue;
          }
          const baseAlias = sourceAliasForTarget({
            kind: "sourceGeometry",
            statementId: lookup.declaration.statementId,
            statementIndex: lookup.declaration.statementIndex,
            category: sourceStatement.category,
            geometryKind: interfaceType === "point" ? "point" : "line",
            interfaceType,
            ...(stageSelection ? { stagePath: stageSelection.stagePath } : {})
          }, callerPath, contextsByPath, moduleMaterialization, exportsByPath);
          const alias = aliasWithPointKey(baseAlias, pointKey);
          members.push({
            interfaceType: memberInterfaceType,
            alias,
            ...(pointAnchorForAlias(alias) ? { anchor: pointAnchorForAlias(alias) } : {})
          });
          continue;
        }
        if (instanceOwner && exportName) {
          // The authored dot belongs to the caller's proved instance. Look up
          // only that runtime child and its exported value, not the spelling
          // of the receiver or a different document's public member.
          const child = childContextFor(callerPath, instanceOwner.statementId);
          const exportEntry = child ? exportsByPath.get(pathKey(child.path))?.get(exportName) : undefined;
          if (!exportEntry) {
            addDiagnostic(runtimeDiagnostic(
              statement,
              span,
              "module-undefined-export",
              `module export「${exportName}」が見つかりません。`,
              { target: exportName }
            ));
            continue;
          }
          const exportedStatement = sourceForPath(child!.path).statements[exportEntry.exported.exportedStatementIndex];
          const constInterface = exportedStatement?.kind === "typedDeclaration" && isDslGeometryValueType(exportedStatement.valueType)
            ? exportedStatement.valueType.kind : null;
          const interfaceType = constInterface ?? moduleGeometryInterfaceTypeOfElement(exportedStatement);
          if (!interfaceType) continue;
          const stageSelection = constInterface ? null : stageSelectionFor(
            exportEntry.exported.exportedStatementIndex,
            exportEntry.exported.exportedStatementId
          );
          const propertyPath = propertyPathFor(stageSelection);
          const pointKey = pointKeyFor(propertyPath);
          if (invalidPropertyFor(propertyPath)) {
            addDiagnostic(runtimeDiagnostic(
              statement,
              span,
              "geometry-array-member-type-mismatch",
              `module export「${exportName}」の property「${propertyPath.join(".")}」を解決できません。`,
              { member: member.text, expected: "point[] または geometry stage", actual: `${interfaceType}.${propertyPath.join(".")}` }
            ));
            continue;
          }
          if (pointKey && (constInterface ? constInterface === "point" : exportedStatement?.kind !== "element" || !isGeometryDeclarationCategory(exportedStatement.category) || !isDerivedPointKeyForGeometryCategory(exportedStatement.category, pointKey))) {
            addDiagnostic(runtimeDiagnostic(
              statement,
              span,
              "geometry-array-member-type-mismatch",
              `module export「${exportName}」の derived point「${pointKey}」を解決できません。`,
              { member: member.text, expected: "point[]", actual: `derived point ${pointKey}` }
            ));
            continue;
          }
          const memberInterfaceType: ModuleGeometryInterfaceType = pointKey ? "point" : interfaceType;
          const actual: GeometryArrayType = { kind: "geometryArray", elementType: memberInterfaceType };
          if (!isGeometryArrayTypeAssignable(actual, parameter.type)) {
            addDiagnostic(runtimeDiagnostic(
              statement,
              span,
              "geometry-array-member-type-mismatch",
              `geometry array argument「${parameter.name}」の member 型が一致しません。`,
              { member: member.text, expected: geometryArrayTypeName(parameter.type), actual: geometryArrayTypeName(actual) }
            ));
            continue;
          }
          const exportAlias = stageSelection
            ? { ...exportEntry.alias, stagePath: stageSelection.stagePath }
            : exportEntry.alias;
          const alias = aliasWithPointKey(exportAlias, pointKey);
          members.push({
            interfaceType: memberInterfaceType,
            alias,
            ...(pointAnchorForAlias(alias) ? { anchor: pointAnchorForAlias(alias) } : {})
          });
          continue;
        }
        addDiagnostic(runtimeDiagnostic(
          statement,
          span,
          "geometry-array-member-unresolved",
          `未解決の geometry array member です: ${member.text}`,
          { member: member.text }
        ));
      }
      if (members.length === parsed.expression.members.length) value = { type: parameter.type, members };
    } else {
      addDiagnostic(runtimeDiagnostic(
        statement,
        argument.valueSpan,
        "geometry-array-value-for-unsupported",
        "geometry array parameter では scalar value-for を使用できません。"
      ));
    }

    parameterValueCache.set(key, value);
    return value;
  };

  function lowerSemantic(
    semantic: GeometryArrayValueSemantic,
    currentPath: readonly string[],
    visited: ReadonlySet<string>,
    cacheKeySuffix = ""
  ): RuntimeArrayValue | null {
    const key = `${cacheKey(currentPath, semantic.statementId)}${cacheKeySuffix}`;
    if (sourceValueCache.has(key)) return sourceValueCache.get(key) ?? null;
    if (!semantic.value || visited.has(key)) return null;
    const nextVisited = new Set([...visited, key]);

    if (semantic.value.kind === "literal") {
      const members: RuntimeArrayMember[] = semantic.value.members.map((member) => {
        if (member.target.kind === "coordinate") {
          return coordinateArrayMember(member.target, currentPath);
        }
        const target = singularTargetFor(member.target, currentPath);
        const alias = target
          ? sourceAliasForTarget(target, currentPath, contextsByPath, moduleMaterialization, exportsByPath)
          : undefined;
        return {
          interfaceType: member.interfaceType,
          alias: alias ?? null,
          ...(pointAnchorForAlias(alias) ? { anchor: pointAnchorForAlias(alias) } : {})
        };
      });
      const value = { type: semantic.type, members };
      sourceValueCache.set(key, value);
      return value;
    }

    if (semantic.value.kind === "map") {
      const mappedValue = semantic.value;
      const sourceValue = lowerValueById(mappedValue.sourceValueId, currentPath, nextVisited);
      const sourceAliases = sourceValue ? aliasesFor(sourceValue) : null;
      // A mapped source must keep its own program and binder until demand.
      // Static alias lowering cannot represent a map nested inside a map.
      const hasMappedSource = sourceAliases?.some((alias) => alias.kind === "mappedValue") === true;
      const frameLocal = isLoopLocalGeometryValue({sourceStatementIndex:semantic.statementIndex},sourceForPath(currentPath).statements);
      if (cacheKeySuffix || mappedValue.rangeSource || !sourceAliases || hasMappedSource || frameLocal) {
        if (
          mappedValue.body &&
          (mappedValue.rangeBounds || mappedValue.sourceIsImmutableCarry || hasMappedSource || sourceValue?.collection !== undefined || ((frameLocal || cacheKeySuffix) && sourceValue !== null))
        ) {
          const value = {
            type: semantic.type,
            members: [],
            collection: {
              kind: "geometryValueMap" as const,
              sourceValueId: mappedValue.sourceValueId,
              ...(mappedValue.rangeBounds ? { scalarSource: true as const } : {}),
              sourceStatementId: cacheKeySuffix ? `${semantic.statementId}:map${cacheKeySuffix}` : semantic.statementId,
              ...(cacheKeySuffix?{authoredSourceStatementId:semantic.statementId}:{}),
              instancePath: [...currentPath],
              binderId: mappedValue.binderId,
              geometryType: mappedValue.resultElementType,
              declaredInterfaceType: mappedValue.resultElementType,
              body: mappedValue.body,
              executionPosition: semantic.statementIndex
            }
          };
          sourceValueCache.set(key, value);
          return value;
        }
        sourceValueCache.set(key, null);
        return null;
      }
      const mappedMembers: RuntimeArrayMember[] = sourceAliases.map((sourceAlias, memberIndex) => {
        const resultInterfaceType = mappedValue.resultElementType;
        const mappedAlias: GeometryAlias = {
          kind: "mappedValue",
          occurrence: {
            sourceStatementId: semantic.statementId,
            instancePath: [...currentPath],
            mappedMemberIndex: memberIndex
          },
          geometryType: resultInterfaceType === "point" ? "point" : "line",
          interfaceType: resultInterfaceType,
          source: sourceAlias,
          mapValueId: semantic.statementId,
          binderId: mappedValue.binderId,
          executionPosition: semantic.statementIndex
        };
        return {
          interfaceType: resultInterfaceType,
          alias: mappedAlias,
          ...(pointAnchorForAlias(mappedAlias) ? { anchor: pointAnchorForAlias(mappedAlias) } : {})
        };
      });
      const value = { type: semantic.type, members: mappedMembers };
      sourceValueCache.set(key, value);
      return value;
    }

    if (semantic.value.kind === "if") {
      if (!semantic.value.condition) {
        sourceValueCache.set(key, null);
        return null;
      }
      const thenValue = lowerSemantic({ ...semantic, value: semantic.value.thenValue }, currentPath, visited, `${cacheKeySuffix}:then`);
      const elseValue = lowerSemantic({ ...semantic, value: semantic.value.elseValue }, currentPath, visited, `${cacheKeySuffix}:else`);
      const thenCollection = thenValue ? collectionNodeForValue(thenValue) : null;
      const elseCollection = elseValue ? collectionNodeForValue(elseValue) : null;
      const value = thenCollection && elseCollection
        ? { type: semantic.type, members: [], collection: { kind: "if" as const, condition: semantic.value.condition, sourceOrder: semantic.statementIndex, sourcePath: [...currentPath], thenBranch: thenCollection, elseBranch: elseCollection } }
        : null;
      sourceValueCache.set(key, value);
      return value;
    }
    if (semantic.value.kind === "match") {
      if (!semantic.value.scrutinee) {
        sourceValueCache.set(key, null);
        return null;
      }
      const arms = semantic.value.arms.map((arm) => {
        const lowered = lowerSemantic({ ...semantic, value: arm.value }, currentPath, visited, `${cacheKeySuffix}:arm:${arm.label}`);
        const value = lowered ? collectionNodeForValue(lowered) : null;
        return value ? { label: arm.label, ...(arm.binderId ? { binderId: arm.binderId } : {}), value } : null;
      });
      if (arms.some((arm) => arm === null)) {
        sourceValueCache.set(key, null);
        return null;
      }
      const value = {
        type: semantic.type,
        members: [],
        collection: {
          kind: "match" as const,
          sourceStatementId: semantic.statementId,
          branchPath: cacheKeySuffix,
          scrutinee: semantic.value.scrutinee,
          sourceOrder: semantic.statementIndex,
          sourcePath: [...currentPath],
          arms: arms as { label: string; binderId?: string; value: RuntimeGeometryCollectionNode }[]
        }
      };
      sourceValueCache.set(key, value);
      return value;
    }

    if (semantic.value.kind === "none") {
      const value = {
        type: semantic.type,
        members: [],
        collection: { kind: "none" as const }
      };
      sourceValueCache.set(key, value);
      return value;
    }

    if (semantic.value.kind === "coalesce") {
      const leftValue = lowerSemantic({ ...semantic, value: semantic.value.left }, currentPath, visited, `${cacheKeySuffix}:left`);
      const rightValue = lowerSemantic({ ...semantic, value: semantic.value.right }, currentPath, visited, `${cacheKeySuffix}:right`);
      const leftCollection = leftValue ? collectionNodeForValue(leftValue) : null;
      const rightCollection = rightValue ? collectionNodeForValue(rightValue) : null;
      const value = leftCollection && rightCollection
        ? {
            type: semantic.type,
            members: [],
            collection: {
              kind: "coalesce" as const,
              leftBranch: leftCollection,
              rightBranch: rightCollection
            }
          }
        : null;
      sourceValueCache.set(key, value);
      return value;
    }

    if (semantic.value.kind === "alias" && semantic.value.targetValueId.startsWith("carry-collection:")) {
      const geometryType = semantic.value.type.elementType;
      const sourceBindingId = semantic.value.targetValueId.slice("carry-collection:".length);
      if (!geometryType || !sourceBindingId) {
        sourceValueCache.set(key, null);
        return null;
      }
      const value: RuntimeArrayValue = {
        type: semantic.type,
        members: [],
        collection: {
          kind: "carryReference",
          collectionValueId: immutableCarryCollectionValueId(moduleCarryBindingIdFor(currentPath, sourceBindingId)),
          geometryType
        }
      };
      sourceValueCache.set(key, value);
      return value;
    }

    const currentSource = sourceForPath(currentPath);
    const currentAnalysis = currentSource.analysis;
    if (!currentAnalysis) {
      sourceValueCache.set(key, null);
      return null;
    }
    const targetSemantic = currentAnalysis.valuesByStatementId.get(semantic.value.targetValueId);
    if (targetSemantic) {
      if (
        semantic.ownerModuleDefinitionStatementIndex !== null &&
        targetSemantic.ownerModuleDefinitionStatementIndex !== semantic.ownerModuleDefinitionStatementIndex
      ) {
        const statement = currentSource.statements[semantic.statementIndex];
        if (statement) addDiagnostic(runtimeDiagnostic(statement, semantic.value.sourceSpan, "module-array-outer-capture", "module body から outer geometry array を暗黙 capture できません。"));
        sourceValueCache.set(key, null);
        return null;
      }
      const targetValue = lowerSemantic(targetSemantic, currentPath, nextVisited);
      const value = targetValue
        ? { type: semantic.type, members: targetValue.members, ...(targetValue.collection ? { collection: targetValue.collection } : {}) }
        : null;
      sourceValueCache.set(key, value);
      return value;
    }

    const parameter = parameterSlotFromValueId(currentAnalysis, semantic.value.targetValueId);
    if (parameter) {
      const parameterValue = lowerParameter(currentPath, parameter.definitionStatementId, parameter.parameterIndex, nextVisited);
      const value = parameterValue
        ? { type: semantic.type, members: parameterValue.members, ...(parameterValue.collection ? { collection: parameterValue.collection } : {}) }
        : null;
      sourceValueCache.set(key, value);
      return value;
    }

    const deferred = parseGeometryArrayDeferredModuleExportId(semantic.value.targetValueId);
    if (deferred) {
      const resolved = lowerArrayExport(currentPath, deferred.instanceStatementId, deferred.exportName, nextVisited);
      const statement = currentSource.statements[semantic.statementIndex];
      if (!resolved.actualType) {
        if (statement) addDiagnostic(runtimeDiagnostic(
          statement,
          semantic.value.sourceSpan,
          "module-undefined-export",
          `module geometry array export「${deferred.exportName}」が見つかりません。`,
          { target: deferred.exportName }
        ));
        sourceValueCache.set(key, null);
        return null;
      }
      if (!isGeometryArrayTypeAssignable(resolved.actualType, semantic.type)) {
        if (statement) addDiagnostic(runtimeDiagnostic(
          statement,
          semantic.value.sourceSpan,
          "geometry-array-assignability-mismatch",
          `module geometry array export「${deferred.exportName}」の型が一致しません。`,
          { actual: geometryArrayTypeName(resolved.actualType), expected: geometryArrayTypeName(semantic.type) }
        ));
        sourceValueCache.set(key, null);
        return null;
      }
      const value = resolved.value
        ? { type: semantic.type, members: resolved.value.members, ...(resolved.value.collection ? { collection: resolved.value.collection } : {}) }
        : null;
      sourceValueCache.set(key, value);
      return value;
    }

    if (recordFieldContentsCollectionIdentityFor(semantic.value.targetValueId)) {
      const value = lowerValueById(semantic.value.targetValueId, currentPath, nextVisited);
      sourceValueCache.set(key, value);
      return value;
    }

    sourceValueCache.set(key, null);
    return null;
  }

  const lowerValueById = (
    valueId: string,
    currentPath: readonly string[],
    visited: ReadonlySet<string>
  ): RuntimeArrayValue | null => {
    const source = sourceForPath(currentPath);
    const contents = recordFieldContentsCollectionIdentityFor(valueId);
    const record = contents ? recordValueCollectionIdentityFor(contents.recordCollectionValueId) : null;
    if (contents && record) {
      const key = `${pathKey(currentPath)}:${valueId}`;
      if (visited.has(key)) return null;
      const paths = record.path.length > 0 ? [record.path] : Array.from({ length: currentPath.length + 1 }, (_, i) => currentPath.slice(0, currentPath.length - i));
      for (const path of paths) {
        const context = contextsByPath.get(pathKey(path));
        const value = context?.definition.recordValues.find(candidate => candidate.value.statementId === record.statementId)
          ?? sourceForPath(path).moduleSemanticAnalysis.rootRecordValuesByStatementId.get(record.statementId);
        if (!value?.target) continue;
        const resolved = recordFieldValueSourceFor(value.target, contents.fieldPath, path, contextsByPath, rootRecordValuesByStatementId, recordCollectionLookup);
        const field = resolved.expression;
        if (field?.kind !== "collection") continue;
        if (field.value?.kind === "alias") return lowerValueById(field.value.targetValueId, resolved.fieldContextPath, new Set([...visited, key]));
        const type = geometryArrayTypeOfDslValueType(field.valueType);
        if (type && field.value?.kind === "literal") {
          const members = field.value.members.map((member): RuntimeArrayMember => {
            // Geometry record-field members retain the canonical Module target
            // in the shared generic collection carrier (see analyzeRecordFieldValue).
            const target = member.target as unknown as NonNullable<ModuleGeometryReferenceSemantic["target"]>;
            const alias = sourceAliasForTarget(target, resolved.fieldContextPath, contextsByPath, moduleMaterialization, exportsByPath, rootRecordValuesByStatementId, recordCollectionLookup);
            return {
              interfaceType: type.elementType,
              alias: alias ?? null,
              ...(pointAnchorForAlias(alias) ? { anchor: pointAnchorForAlias(alias) } : {})
            };
          });
          return { type, members };
        }
      }
      return null;
    }
    const semantic = source.analysis?.valuesByStatementId.get(valueId);
    if (semantic) return lowerSemantic(semantic, currentPath, visited);
    const parameter = source.analysis ? parameterSlotFromValueId(source.analysis, valueId) : null;
    if (parameter) return lowerParameter(currentPath, parameter.definitionStatementId, parameter.parameterIndex, visited);
    const deferred = parseGeometryArrayDeferredModuleExportId(valueId);
    if (deferred) return lowerArrayExport(currentPath, deferred.instanceStatementId, deferred.exportName, visited).value;
    return null;
  };

  function resolveWholeReference(
    source: string,
    statementIndex: number,
    currentPath: readonly string[],
    visited: ReadonlySet<string>
  ): RuntimeResult {
    const runtimeSource = sourceForPath(currentPath);
    const ownerIndex = moduleOwnerIndexOf(runtimeSource.statements, statementIndex);
    const authored = runtimeSource.moduleSemanticAnalysis.stagedRootScalarReferenceRoles;
    const candidate = authored ? parseDslAuthoredGeometryOperandReference(source.trim()) : null;
    const member = candidate?.postfix?.length === 1 ? candidate.postfix[0] : undefined;
    if (candidate && member?.kind === "member") {
      const receiver = resolveSourceLexicalPath(runtimeSource.sourceNamespace, statementIndex, candidate.path, { authoredRolePath: true });
      return receiver.kind === "resolved" && receiver.declaration.kind === "moduleInstance" &&
        moduleOwnerIndexOf(runtimeSource.statements, receiver.declaration.statementIndex) === ownerIndex
        ? lowerArrayExport(currentPath, receiver.declaration.statementId, member.name, visited)
        : { value: null, actualType: null };
    }
    const reference = parsedSourceReference(source);
    const path = reference && !reference.property && reference.occurrenceIndex === null ? reference.path : null;
    if (!path || path.segments.length === 0) return { value: null, actualType: null };
    if (path.segments.length === 1 && !path.absolute && ownerIndex !== null) {
      const owner = runtimeSource.statements[ownerIndex];
      const definitionId = runtimeSource.stableStatementIdByIndex.get(ownerIndex);
      if (owner?.kind === "moduleDefinition" && definitionId) {
        const parameterIndex = owner.parameters.findIndex((parameter) => parameter.name === path.segments[0]);
        if (parameterIndex >= 0) {
          const parameterType = geometryArrayTypeOfModuleParameter(owner.parameters[parameterIndex]!);
          if (parameterType) {
            return {
              value: lowerParameter(currentPath, definitionId, parameterIndex, visited),
              actualType: parameterType,
              valueId:`${definitionId}:parameter:${parameterIndex}`,
              ownerPath:currentPath,
              sourceOrder: ownerIndex
            };
          }
        }
      }
    }

    const lookup = resolveSourceLexicalPath(runtimeSource.sourceNamespace, statementIndex, path);
    if (lookup.kind === "resolved") {
      const semantic = runtimeSource.analysis?.valuesByStatementIndex.get(lookup.declaration.statementIndex);
      return semantic
        ? {
            value: lowerSemantic(semantic, currentPath, visited),
            actualType: semantic.type,
            valueId: semantic.statementId,
            ownerPath:semantic.ownerModuleDefinitionStatementIndex===null?[]:currentPath,
            sourceOrder: semantic.statementIndex
          }
        : { value: null, actualType: null };
    }
    if (!authored && lookup.kind === "invalidTraversal" && lookup.declaration.kind === "moduleInstance" && path.segments.length === 2) {
      return lowerArrayExport(currentPath, lookup.declaration.statementId, path.segments[1]!, visited);
    }
    return { value: null, actualType: null };
  }

  // Validate supplied array parameter arguments once per concrete instance and
  // deferred export aliases once per reachable instance path. This keeps
  // source diagnostics independent from whether a particular list consumer
  // happens to execute.
  for (const context of contextsByPath.values()) {
    const contextSource = sourceForPath(context.path);
    const contextAnalysis = contextSource.analysis;
    if (!contextAnalysis) continue;
    const parameters = contextAnalysis.moduleParameters.filter((parameter) => parameter.definitionStatementId === context.definitionStatementId);
    for (const parameter of parameters) lowerParameter(context.path, parameter.definitionStatementId, parameter.parameterIndex, new Set());
    for (const semantic of contextAnalysis.values) {
      if (semantic.ownerModuleDefinitionStatementIndex === context.definition.statementIndex) lowerSemantic(semantic, context.path, new Set());
    }
  }
  for (const semantic of rootSource.analysis?.values ?? []) {
    if (semantic.ownerModuleDefinitionStatementIndex === null) lowerSemantic(semantic, [], new Set());
  }

  const collectionValueTargetFor = (
    resolved: RuntimeResult,
    token: string,
    statementIndex: number,
    currentPath: readonly string[]
  ): GeometryCollectionInputTargetSource | null => {
    if (!resolved.value?.collection) return null;
    return {
      kind: "collectionValue",
      collectionValueId: resolved.valueId ?? token.trim(),
      targetSourceOrder: resolved.sourceOrder ?? statementIndex,
      value: resolved.value.collection,
      ownerPath:resolved.ownerPath,
      currentPath
    };
  };

  const resolveLineReferenceList = (token: string, statementIndex: number, currentPath: readonly string[]) => {
    const resolved = resolveWholeReference(token, statementIndex, currentPath, new Set());
    if (!resolved.value || resolved.value.type.elementType === "point") return null;
    const deferred = collectionValueTargetFor(resolved, token, statementIndex, currentPath);
    if (deferred) return deferred;
    const aliases = aliasesFor(resolved.value);
    if (aliases?.some((alias) => alias.kind === "line" && Boolean(alias.stagePath?.length))) {
      return {
        kind: "collectionValue",
        collectionValueId: resolved.valueId ?? token.trim(),
        targetSourceOrder: resolved.sourceOrder ?? statementIndex,
        value: { kind: "leaf", aliases },
        ownerPath:resolved.ownerPath,
        currentPath
      } satisfies GeometryCollectionInputTargetSource;
    }
    const ids: ElementId[] = [];
    for (const member of resolved.value.members) {
      if (!isModuleGeometryInterfaceAssignable(member.interfaceType, "path") || member.alias?.kind !== "line") return null;
      ids.push(member.alias.elementId);
    }
    return ids;
  };

  const pointAnchorsFor = (value: RuntimeArrayValue): readonly PointAnchor[] | null => {
    if (value.type.elementType !== "point") return null;
    const anchors: PointAnchor[] = [];
    for (const member of value.members) {
      if (member.interfaceType !== "point" || !member.anchor) return null;
      anchors.push(member.anchor);
    }
    return anchors;
  };

  const resolvePointReferenceList = (token: string, statementIndex: number, currentPath: readonly string[]) => {
    const resolved = resolveWholeReference(token, statementIndex, currentPath, new Set());
    if (resolved.value) return collectionValueTargetFor(resolved, token, statementIndex, currentPath) ?? pointAnchorsFor(resolved.value);

    const parsed = parseGeometryArrayExpression(token);
    if (!parsed.expression || parsed.diagnostics.length || parsed.expression.kind !== "literal") return null;
    const anchors: PointAnchor[] = [];
    for (const member of parsed.expression.members) {
      const coordinate = coordinateAnchor(member.text);
      if (coordinate) {
        anchors.push(coordinate);
        continue;
      }
      const runtimeSource = sourceForPath(currentPath);
      const authored = runtimeSource.moduleSemanticAnalysis.stagedRootScalarReferenceRoles;
      const reference = authored ? parseDslAuthoredGeometryOperandReference(member.text.trim()) : null;
      const exportedMember = reference?.postfix?.[0];
      if (reference && exportedMember?.kind === "member") {
        if (reference.occurrenceRange) return null; // An indexed export must use the typed collection target.
        const instance = resolveSourceLexicalPath(runtimeSource.sourceNamespace, statementIndex, reference.path, {
          authoredRolePath: true
        });
        if (instance.kind !== "resolved" || instance.declaration.kind !== "moduleInstance") return null;
        const child = childContextFor(currentPath, instance.declaration.statementId);
        const entry = child ? exportsByPath.get(pathKey(child.path))?.get(exportedMember.name) : undefined;
        const selected = entry ? aliasWithPointKey(entry.alias, reference.property) : null;
        if (selected?.kind !== "point") return null;
        anchors.push(selected.anchor);
        continue;
      }
      const path = referencePath(member.text);
      if (!path || path.segments.length === 0) return null;
      const pointKey = parsedSourceReference(member.text)?.property ?? null;
      const ownerIndex = moduleOwnerIndexOf(runtimeSource.statements, statementIndex);
      let alias: GeometryAlias | null = null;
      if (path.segments.length === 1 && !path.absolute && ownerIndex !== null) {
        const owner = runtimeSource.statements[ownerIndex];
        const definitionId = runtimeSource.stableStatementIdByIndex.get(ownerIndex);
        if (owner?.kind === "moduleDefinition" && definitionId) {
          const parameterIndex = owner.parameters.findIndex((parameter) => parameter.name === path.segments[0]);
          if (parameterIndex >= 0 && !geometryArrayTypeOfModuleParameter(owner.parameters[parameterIndex]!)) {
            const interfaceType = moduleGeometryInterfaceTypeOf(owner.parameters[parameterIndex]!.type);
            if (interfaceType) {
              const baseAlias = sourceAliasForTarget({
                kind: "parameter",
                definitionStatementId: definitionId,
                parameterIndex,
                geometryKind: interfaceType === "point" ? "point" : "line"
              }, currentPath, contextsByPath, moduleMaterialization, exportsByPath);
              alias = aliasWithPointKey(baseAlias, pointKey);
            }
          }
        }
      }
      if (!alias) {
        const lookup = resolveSourceLexicalPath(runtimeSource.sourceNamespace, statementIndex, path);
        if (lookup.kind === "resolved") {
          const sourceStatement = lookup.declaration.statement;
          const interfaceType = moduleGeometryInterfaceTypeOfElement(sourceStatement);
          if (sourceStatement.kind === "element" && isGeometryDeclarationCategory(sourceStatement.category) && interfaceType) {
            if (!pointKey || isDerivedPointKeyForGeometryCategory(sourceStatement.category, pointKey)) {
              const baseAlias = sourceAliasForTarget({
                kind: "sourceGeometry",
                statementId: lookup.declaration.statementId,
                statementIndex: lookup.declaration.statementIndex,
                category: sourceStatement.category,
                geometryKind: interfaceType === "point" ? "point" : "line",
                interfaceType
              }, currentPath, contextsByPath, moduleMaterialization, exportsByPath);
              alias = aliasWithPointKey(baseAlias, pointKey);
            }
          }
        } else if (lookup.kind === "invalidTraversal" && lookup.declaration.kind === "moduleInstance" && path.segments.length === 2) {
          const child = childContextFor(currentPath, lookup.declaration.statementId);
          const exportEntry = child ? exportsByPath.get(pathKey(child.path))?.get(path.segments[1]!) : undefined;
          if (exportEntry) alias = aliasWithPointKey(exportEntry.alias, pointKey);
        }
      }
      if (alias?.kind !== "point") return null;
      anchors.push(alias.anchor);
    }
    return anchors;
  };

  const indexedSource = (token: string) => {
    const parsed = parseScalarExpression(token, { start: 0, end: token.length });
    return parsed.ast?.kind === "collectionIndex" && parsed.ast.index.kind === "numberLiteral"
      ? { base: parsed.ast.name, index: parsed.ast.index.value }
      : null;
  };

  function aliasesFor(value: RuntimeArrayValue): Array<Exclude<GeometryAlias, { kind: "collectionIndex" }>> | null {
    // A deferred collection has no eagerly materialized member roster.
    // Its empty placeholder members are not proof of an empty array.
    if (value.collection) return value.collection.kind === "leaf" ? [...value.collection.aliases] : null;
    if (value.members.some((member) => member.alias?.kind === "collectionIndex")) return null;
    return value.members.flatMap((member) => {
      if (member.alias) return [member.alias as Exclude<GeometryAlias, { kind: "collectionIndex" }>];
      return member.anchor ? [{ kind: "point" as const, anchor: member.anchor }] : [];
    }).length === value.members.length
      ? value.members.map((member) => (member.alias ?? { kind: "point" as const, anchor: member.anchor! }) as Exclude<GeometryAlias, { kind: "collectionIndex" }>)
      : null;
  }

  const resolveGeometryArrayAliasesForValueId = (valueId: string, currentPath: readonly string[]) => {
    const value = lowerValueById(valueId, currentPath, new Set());
    return value ? aliasesFor(value) : null;
  };
  const resolveGeometryArrayAliasesForParameter = (definitionStatementId: string, parameterIndex: number, currentPath: readonly string[]) => {
    const value = lowerParameter(currentPath, definitionStatementId, parameterIndex, new Set());
    return value ? aliasesFor(value) : null;
  };
  const resolveGeometryArrayCollectionForValueId = (valueId: string, currentPath: readonly string[]) => {
    const value = lowerValueById(valueId, currentPath, new Set());
    return value ? collectionNodeForValue(value) : null;
  };

  const endpointCollection = (node: RuntimeGeometryCollectionNode, pointKey: string): RuntimeGeometryCollectionNode | null => {
    switch (node.kind) {
      case "leaf": {
        const aliases = node.aliases.map(alias => aliasWithPointKey(alias, pointKey));
        return aliases.every((alias): alias is Exclude<GeometryAlias, { kind: "collectionIndex" }> => alias != null && alias.kind !== "collectionIndex")
          ? { ...node, aliases } : null;
      }
      case "none": return node;
      case "if": {
        const thenBranch = endpointCollection(node.thenBranch, pointKey);
        const elseBranch = endpointCollection(node.elseBranch, pointKey);
        return thenBranch && elseBranch ? { ...node, thenBranch, elseBranch } : null;
      }
      case "match": {
        const arms = node.arms.flatMap(arm => {
          const value = endpointCollection(arm.value, pointKey);
          return value ? [{ ...arm, value }] : [];
        });
        return arms.length === node.arms.length ? { ...node, arms } : null;
      }
      case "coalesce": {
        const leftBranch = endpointCollection(node.leftBranch, pointKey);
        const rightBranch = endpointCollection(node.rightBranch, pointKey);
        return leftBranch && rightBranch ? { ...node, leftBranch, rightBranch } : null;
      }
      // These sources are materialized only when evaluated. Do not replace
      // them with an eager or spelling-based endpoint approximation.
      case "carryReference":
      case "geometryValueMap": return null;
    }
  };

  const indexedTargetFor = (
    target: Extract<ModuleGeometryReferenceSemantic["target"], { kind: "collectionIndex" }> | undefined,
    resolved: RuntimeArrayValue | null,
    expectedGeometryKind: "point" | "line",
    currentPath: readonly string[],
    preserveMappedMemberSelection = false
  ): PointAnchor | RuntimeGeometryInputTarget | null => {
    if (!target || !resolved) return null;
    if (resolved.collection) {
      const value = target.pointKey ? endpointCollection(resolved.collection, target.pointKey) : resolved.collection;
      if (!value) return null;
      const members = value.kind === "leaf" ? value.aliases : [];
      return {
        kind: "collectionIndex",
        target,
        members,
        value,
        currentPath
      } satisfies GeometryInputTargetSource;
    }
    const sourceAliases = aliasesFor(resolved);
    if (!sourceAliases) return null;
    const aliases = target.pointKey ? sourceAliases.flatMap(alias => {
      const endpoint = aliasWithPointKey(alias, target.pointKey!);
      return endpoint ? [endpoint] : [];
    }) : sourceAliases;
    if (aliases.length !== sourceAliases.length) return null;
    if (target.index.ast.kind === "numberLiteral") {
      const member = aliases[target.index.ast.value];
      if (member?.kind === "mappedValue" && preserveMappedMemberSelection) {
        return {
          kind: "collectionIndex",
          target,
          members: aliases,
          currentPath
        } satisfies GeometryInputTargetSource;
      }
      if (member) {
        return member.kind === "mappedValue"
          ? geometryInputTargetForAlias(member)
          : expectedGeometryKind === "point"
            ? pointAnchorForAlias(member) ?? null
            : geometryInputTargetForAlias(member);
      }
      if (expectedGeometryKind === "point") return null;
      // The collection resolved; only the selected index is invalid. Retain
      // the target so the evaluator reports the bounds error without treating
      // it or its neighboring list members as unresolved names.
    }
    if (expectedGeometryKind === "line" && aliases.some((alias) => alias.kind === "point")) return null;
    const members = aliases.flatMap((alias) => {
      const lowered = geometryInputTargetForAlias(alias);
      return lowered ? [lowered] : [];
    });
    return members.length === aliases.length
      ? {
          kind: "collectionIndex",
          target,
          members: aliases,
          currentPath
        } satisfies GeometryInputTargetSource
      : null;
  };

  // An immutable carry is installed by its owning loop, not by authored
  // array materialization. Keep its exact source receipt for the common
  // per-instance collection-index lowering, regardless of geometry role.
  const deferredCarryIndexFor = (
    target: Extract<ModuleGeometryReferenceSemantic["target"], { kind: "collectionIndex" }>,
    statementIndex: number,
    currentPath: readonly string[],
    role: "point" | "line"
  ): GeometryInputTargetSource | null => {
    const carry = target.carrySource;
    if (!carry || target.expectedGeometryKind !== role ||
        target.collectionValueId !== immutableCarryCollectionValueId(carry.bindingId)) return null;
    const moduleContext = currentPath.length > 0 ? contextsByPath.get(pathKey(currentPath)) : undefined;
    if (!moduleContext) return null;
    const runtimeSource = sourceForPath(currentPath);
    if (moduleContext.definitionDocumentId && runtimeSource.documentId !== moduleContext.definitionDocumentId) return null;
    const ownerIndex = moduleOwnerIndexOf(runtimeSource.statements, statementIndex);
    if (ownerIndex === null || runtimeSource.stableStatementIdByIndex.get(ownerIndex) !== moduleContext.definitionStatementId ||
        runtimeSource.stableStatementIdByIndex.get(carry.ownerStatementIndex) !== carry.ownerStatementId ||
        moduleOwnerIndexOf(runtimeSource.statements, carry.ownerStatementIndex) !== ownerIndex) return null;
    const selectedType = target.pointKey ? "point" : target.elementInterfaceType;
    if (!isModuleGeometryInterfaceAssignable(selectedType, target.expectedInterfaceType ?? (role === "point" ? "point" : "path"))) return null;
    return { kind: "collectionIndex", target, members: [], currentPath };
  };

  const resolveLineReferenceTargetAt = (token: string, statementIndex: number, currentPath: readonly string[], target?: ModuleGeometryReferenceSemantic["target"]) => {
    if (target?.kind === "collectionIndex") {
      if (target.carrySource) return deferredCarryIndexFor(target, statementIndex, currentPath, "line");
      const value = parseGeometryArrayDeferredModuleExportId(target.collectionValueId)
        ? lowerValueById(target.collectionValueId, currentPath, new Set())
        : resolveWholeReference(target.source, statementIndex, currentPath, new Set()).value;
      const indexed = indexedTargetFor(target, value, "line", currentPath);
      return indexed && "kind" in indexed ? indexed : null;
    }
    const indexed = indexedSource(token);
    if (!indexed || !Number.isInteger(indexed.index) || indexed.index < 0) return null;
    const resolved = resolveWholeReference(indexed.base, statementIndex, currentPath, new Set());
    const member = resolved.value?.members[indexed.index];
    if (!member || !isModuleGeometryInterfaceAssignable(member.interfaceType, "path") || !member.alias) return null;
    if (member.alias.kind === "line") {
      return {
        kind: "drawable" as const,
        elementId: member.alias.elementId,
        geometryType: member.alias.interfaceType ?? "line" as const,
        ...(member.alias.stagePath ? { stagePath: member.alias.stagePath } : {})
      };
    }
    if (member.alias.kind === "value" && member.alias.geometryType === "line") {
      return {
        kind: "geometryValue" as const,
        occurrence: member.alias.occurrence,
        geometryType: member.alias.interfaceType === "path" ? "path" as const : "line" as const
      };
    }
    return null;
  };

  const resolvePointReferenceAt = (token: string, statementIndex: number, currentPath: readonly string[], target?: ModuleGeometryReferenceSemantic["target"]): PointAnchor | RuntimeGeometryInputTarget | null => {
    if (target?.kind === "collectionIndex") {
      if (target.carrySource) return deferredCarryIndexFor(target, statementIndex, currentPath, "point");
      const value = parseGeometryArrayDeferredModuleExportId(target.collectionValueId)
        ? lowerValueById(target.collectionValueId, currentPath, new Set())
        : resolveWholeReference(target.source, statementIndex, currentPath, new Set()).value;
      const indexed = indexedTargetFor(target, value, "point", currentPath);
      if (!indexed) return null;
      return "target" in indexed || "mode" in indexed || "kind" in indexed ? indexed : null;
    }
    const indexed = indexedSource(token);
    if (!indexed || !Number.isInteger(indexed.index) || indexed.index < 0) return null;
    const resolved = resolveWholeReference(indexed.base, statementIndex, currentPath, new Set());
    const anchors = resolved.value ? pointAnchorsFor(resolved.value) : null;
    return anchors?.[indexed.index] ?? null;
  };

  const resolveGeometryCollectionIndexForValue = (
    target: Extract<ModuleGeometryReferenceSemantic["target"], { kind: "collectionIndex" }>,
    currentPath: readonly string[],
    expectedGeometryKind: "point" | "line"
  ) => indexedTargetFor(
    target,
    lowerValueById(target.collectionValueId, currentPath, new Set()),
    expectedGeometryKind,
    currentPath,
    true
  );

  const resolveGeometryCollectionIndexLineForValue = (
    target: Extract<ModuleGeometryReferenceSemantic["target"], { kind: "collectionIndex" }>,
    currentPath: readonly string[]
  ): RuntimeGeometryInputTarget | null => {
    const indexed = resolveGeometryCollectionIndexForValue(target, currentPath, "line");
    return indexed && "kind" in indexed ? indexed : null;
  };

  const resolveGeometryCollectionIndexPointForValue = (
    target: Extract<ModuleGeometryReferenceSemantic["target"], { kind: "collectionIndex" }>,
    currentPath: readonly string[]
  ): PointAnchor | RuntimeGeometryInputTarget | null => {
    const indexed = resolveGeometryCollectionIndexForValue(target, currentPath, "point");
    return indexed && ("target" in indexed || "mode" in indexed || "kind" in indexed) ? indexed : null;
  };

  const acceptsDeferredLineListExport = (reference: ModuleGeometryReferenceSemantic, currentPath: readonly string[]) => {
    if (reference.role !== "lineReferenceList" || reference.target?.kind !== "deferredModuleExport") return false;
    const exported = arrayExportSemantic(currentPath, reference.target.instanceStatementId, reference.target.exportName)?.exported;
    return Boolean(exported && exported.type.elementType !== "point");
  };

  return {
    diagnostics,
    resolveLineReferenceList,
    resolvePointReferenceList,
    resolveLineReferenceTargetAt,
    resolvePointReferenceAt,
    resolveGeometryCollectionIndexLineForValue,
    resolveGeometryCollectionIndexPointForValue,
    acceptsDeferredLineListExport,
    resolveGeometryArrayAliasesForValueId,
    resolveGeometryArrayAliasesForParameter,
    resolveGeometryArrayCollectionForValueId
  };
};
