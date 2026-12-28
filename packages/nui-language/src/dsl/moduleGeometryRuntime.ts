import { directGeometryParameterForExport } from "./moduleDirectParameterExport";
import { referenceAnchor } from "../model/pointAnchors";
import type { CadElement, ElementId, GeometryInputCollectionNode, GeometryInputTarget, GeometryValueOccurrence, PointAnchor } from "../types/geometry";
import type { DslDiagnostic, DslStatement } from "./dslTypes";
import type { DslGeometryResolverOverrides } from "./dslApplyArgs";
import type { MaterializedExecutionStatement, ModuleMaterialization } from "./moduleMaterialization";
import {
  isModuleGeometryInterfaceAssignable,
  moduleRuntimeGeometryKindOf,
  type ModuleGeometryInterfaceType
} from "./moduleGeometryInterfaces";
import type {
  ModuleArgumentSemantic,
  ModuleGeometryPropertySourceTarget,
  ModuleGeometryReferenceSemantic,
  ModuleGeometryReferenceSite,
  ModuleGeometrySourceTarget,
  ModulePointCoordinateSemantic,
  ModuleSemanticAnalysis,
  ModuleScalarExpressionSemantic,
  ResolvedModuleExport,
} from "./moduleSemanticTypes";
import { moduleMutationOwnershipDiagnostics } from "./moduleMutationOwnership";
import { buildModuleGeometryArrayRuntime } from "./moduleGeometryArrayRuntime";
import {
  boundModuleGeometryExport, boundModuleGeometryViewExport,
  diagnosticForExport,
  diagnosticForExportNamespace,
  geometryCarrySourceForTarget,
  geometryKindOfCategory,
  lowerReference, lowerAliasWithPointKey, lowerAliasWithStagePath,
  moduleCarryBindingIdFor,
  pathKey,
  propertyForAlias,
  resolverForBody,
  runtimeEntryForBody,
  sourceAliasForTarget,
  type ExportEntry,
  type GeometryAlias,
  geometryInputTargetSourceForAlias,
  type RuntimeGeometryInputTarget,
  type GeometryInputTargetSource,
  type ModulePublishedGeometryLookup,
  type ForGroupOccurrenceInputTargetSource,
  type GeneratedOccurrenceAuthoredInputSite,
  type RuntimeGeometryCollectionNode,
  type InstanceContext,
  type RecordCollectionLookup,
  type ModuleGeometryPropertyRuntimeTarget,
  type ImmutableAliasPreservation
} from "./moduleGeometryRuntimeLowering";
import type { ModuleRuntimeContext } from "./moduleRuntimeContext";
import { resolveSourceLexicalPath, type SourceLexicalNamespaceIndex } from "./sourceLexicalNamespaceIndex";
import type { DslReferencePath } from "./dslReferenceTokens";
import { moduleOwnerIndexOf } from "./moduleSemanticAnalysis";

export type { ModuleGeometryPropertyRuntimeTarget };

export type ModuleGeometryBuiltinRuntimeTarget =
  | { kind: "collectionIndex"; source: GeometryInputTargetSource; geometryType: ModuleGeometryInterfaceType; projectionPointKey?: string; stagePath?: readonly string[] }
  | {
      kind: "drawable";
      elementId: ElementId;
      geometryType: ModuleGeometryInterfaceType;
      pointKey?: string;
      stagePath?: readonly string[];
    }
  | {
      kind: "geometryValue";
      occurrence: GeometryValueOccurrence;
      geometryType: ModuleGeometryInterfaceType;
      pointKey?: string;
      stagePath?: readonly string[];
    }
  | {
      kind: "forGroupOccurrence";
      templateElementId: ElementId;
      targetSourceOrder: number;
      index: ModuleScalarExpressionSemantic | null;
      indexPath?: readonly string[];
      templateOwnerPath?: readonly string[];
      geometryType: ModuleGeometryInterfaceType;
      pointKey?: string;
      stagePath?: readonly string[];
    }
  | {
      kind: "geometryCarry";
      bindingId: string;
      geometryType: ModuleGeometryInterfaceType;
      pointKey?: string;
      stagePath?: readonly string[];
    };

/** Statement-for transport only. Never consumed as an ordinary geometry leaf. */
export type OptionalGeometryIterationSource = {
  geometryType: "point" | "line" | "path";
  members: readonly (
    | { kind: "some"; target: Extract<GeometryInputTarget, { kind: "drawable" | "geometryValue" | "coordinate" }> }
    | { kind: "none" }
    | { kind: "unavailable" }
  )[];
};

export type ModuleGeometryRuntimeCompilation = {
  diagnostics: readonly DslDiagnostic[];
  resolversByRuntimeElementId: ReadonlyMap<ElementId, DslGeometryResolverOverrides>;
  geometryInputTargetsByRuntimeElementId: ReadonlyMap<ElementId, ReadonlyMap<string, GeometryInputTarget | readonly GeometryInputTarget[]>>;
  geometryInputTargetSourcesByRuntimeElementId: ReadonlyMap<ElementId, ReadonlyMap<string, RuntimeGeometryInputTarget | readonly RuntimeGeometryInputTarget[]>>;
  /** Exact authored sites carried through successful scalar lowering by runtime singleton slot. */
  geometryInputAuthoredOccurrenceSitesByRuntimeElementId?: ReadonlyMap<ElementId, ReadonlyMap<string, GeneratedOccurrenceAuthoredInputSite>>;
  lowerSelectedGeneratedExportInput?: (source:RuntimeGeometryInputTarget,statementIndex:number)=>{target:Extract<GeometryInputTarget,{kind:"forGroupOccurrence"}>;sourceOrder:number}|null;
  geometryCollectionNodesByValueId?: ReadonlyMap<string, GeometryInputCollectionNode>;
  optionalGeometryIterationSources?: ReadonlyMap<string, OptionalGeometryIterationSource>;
  parameterBindingsByDrawableId?: ReadonlyMap<ElementId, readonly ModuleDrawableParameterBinding[]>;
  parameterOccurrenceSources?: readonly ModuleParameterOccurrence<ForGroupOccurrenceInputTargetSource>[];
  parameterOccurrenceRequests?: readonly ModuleParameterOccurrenceRequest[];
  /** A projection of the existing compiler export table; performs no resolution. */
  compiledLineExport?: (path: readonly string[], name: string) => {
    exported: Extract<ResolvedModuleExport, { kind: "geometry" }>;
    elementId: ElementId;
    stagePath?: readonly string[];
    generated?: { loopId: ElementId; indexPath: readonly string[]; templateOwnerPath: readonly string[] };
  } | undefined;
  /** Exact named caller-point origin via a directly published required input.
   * Read-only authority; never grants ownership to the receiving instance. */
  resolveRootPointInputExport?: (statementIndex:number,receiver:DslReferencePath,memberName:string)=>{
    pointId:ElementId;instanceId:ElementId;exportedStatementId:string;
  }|null;
  /** Exact root authored member lookup for ordinary drawable exports. */
  resolveRootAuthoredDrawableMember?: (statementIndex: number, receiver: DslReferencePath, memberName: string) => ElementId | null;
  resolvePropertyTarget: (
    target: ModuleGeometryPropertySourceTarget,
    instancePath: readonly string[],
    elementsById: ReadonlyMap<ElementId, CadElement>
  ) => ModuleGeometryPropertyRuntimeTarget | undefined;
  /** Read-only declaration provenance through the same compiler-owned
   * binding and alias lowering as ordinary geometry reads. */
  resolveImmutableGeometryTarget?:(
    request:{kind:"reference";target:ModuleGeometrySourceTarget}|{kind:"property";target:ModuleGeometryPropertySourceTarget},
    instancePath:readonly string[],
    elementsById:ReadonlyMap<ElementId,CadElement>
  )=>{occurrence:GeometryValueOccurrence;interfaceType?:ModuleGeometryInterfaceType;pointKey?:string;
    stagePath?:readonly string[];declared:boolean}|null|undefined;
  resolveBuiltinTarget: (
    target: ModuleGeometrySourceTarget,
    instancePath: readonly string[],
    expectedGeometryType: ModuleGeometryInterfaceType
  ) => ModuleGeometryBuiltinRuntimeTarget | undefined;
  resolvePointReferenceList: (
    token: string,
    statementIndex: number,
    currentPath: readonly string[]
  ) => readonly PointAnchor[] | RuntimeGeometryInputTarget | null;
  resolveGeometryCollectionIndexPoint: (
    target: Extract<ModuleGeometrySourceTarget, { kind: "collectionIndex" }>,
    currentPath: readonly string[]
  ) => PointAnchor | RuntimeGeometryInputTarget | null;
  resolveGeometryCollectionIndexLine: (
    target: Extract<ModuleGeometrySourceTarget, { kind: "collectionIndex" }>,
    currentPath: readonly string[]
  ) => RuntimeGeometryInputTarget | null;
  /** The canonical public binding, as well as the lowered input it supplies. */
  resolvePublishedGeometryInput?: (target: ModulePublishedGeometryLookup | Extract<ModuleGeometrySourceTarget, { kind: "deferredModuleExport" | "instanceViewMember" }>, instancePath: readonly string[]) => {
    instancePath: readonly string[];
    exported: Extract<ResolvedModuleExport, { kind: "geometry" }>;
    input: RuntimeGeometryInputTarget;
    coordinate?: ModulePointCoordinateSemantic;
  } | undefined;
  resolveInputTarget?: (target: ModuleGeometrySourceTarget, instancePath: readonly string[]) => RuntimeGeometryInputTarget | null;
  coordinateAliasForReference?: (
    reference: ModuleGeometryReferenceSemantic, instancePath: readonly string[]
  ) => { coordinate: ModulePointCoordinateSemantic; path: readonly string[] } | undefined;
  coordinateForReference: (
    reference: ModuleGeometryReferenceSemantic,
    instancePath: readonly string[]
  ) => ModulePointCoordinateSemantic | undefined;
  resolveGeometryArrayAliasesForValueId?: (valueId: string, currentPath: readonly string[]) => readonly GeometryAlias[] | null;
  resolveGeometryArrayCollectionForValueId?: (valueId: string, currentPath: readonly string[]) => RuntimeGeometryCollectionNode | null;
};

export type ModuleParameterOccurrence<T> = { bindingKey: string; instanceId: ElementId; target: T };
export type ModuleParameterOccurrenceRequest = ModuleParameterOccurrence<Extract<GeometryInputTarget, { kind: "forGroupOccurrence" }>>;

type ModuleDrawableParameterBinding = {
  parameter: import("./moduleSemanticTypes").ResolvedModuleParameter;
  instancePath: readonly string[];
  geometryType: ModuleGeometryInterfaceType;
  collectionIndex?: number;
  occurrenceBindingKey?: string;
  pointKey?: string;
  stagePath?: readonly string[];
};

export const buildModuleGeometryRuntime = ({
  statements,
  stableStatementIdByIndex,
  moduleSemanticAnalysis,
  moduleMaterialization,
  moduleRuntimeContext,
  sourceNamespace,
  rootRecordValuesByStatementId = moduleSemanticAnalysis.rootRecordValuesByStatementId
}: {
  statements: readonly DslStatement[];
  stableStatementIdByIndex: ReadonlyMap<number, string>;
  moduleSemanticAnalysis: ModuleSemanticAnalysis;
  moduleMaterialization: ModuleMaterialization;
  moduleRuntimeContext?: ModuleRuntimeContext;
  sourceNamespace?: SourceLexicalNamespaceIndex;
  rootRecordValuesByStatementId?: ReadonlyMap<string, import("./moduleSemanticTypes").ModuleRecordValueSemantic>;
}): ModuleGeometryRuntimeCompilation => {
  const diagnostics: DslDiagnostic[] = [];
  const contextsByPath = new Map<string, InstanceContext>();
  const exportsByPath = new Map<string, ReadonlyMap<string, ExportEntry>>();
  const resolversByRuntimeElementId = new Map<ElementId, DslGeometryResolverOverrides>();
  const geometryInputTargetsByRuntimeElementId = new Map<ElementId, Map<string, GeometryInputTarget | readonly GeometryInputTarget[]>>();
  const geometryInputTargetSourcesByRuntimeElementId = new Map<ElementId, Map<string, RuntimeGeometryInputTarget | readonly RuntimeGeometryInputTarget[]>>();
  const isTargetList = (target: RuntimeGeometryInputTarget | readonly RuntimeGeometryInputTarget[]): target is readonly RuntimeGeometryInputTarget[] => Array.isArray(target);
  const appendGeometryInputTargets = (
    existing: RuntimeGeometryInputTarget | readonly RuntimeGeometryInputTarget[] | undefined,
    target: RuntimeGeometryInputTarget | readonly RuntimeGeometryInputTarget[]
  ): RuntimeGeometryInputTarget | readonly RuntimeGeometryInputTarget[] => {
    if (!existing) return target;
    const existingTargets = isTargetList(existing) ? existing : [existing];
    const newTargets = isTargetList(target) ? target : [target];
    return [...existingTargets, ...newTargets];
  };

  let geometryArrays: ReturnType<typeof buildModuleGeometryArrayRuntime> | undefined;
  const recordCollectionLookup: RecordCollectionLookup = (valueId, path) => {
    const context = contextsByPath.get(pathKey(path));
    const namespace = context?.definitionDocumentId && moduleRuntimeContext
      ? moduleRuntimeContext.documentFor(context.definitionDocumentId)?.sourceLexicalNamespace : sourceNamespace;
    const value = namespace?.geometryArraySemanticAnalysis?.genericValuesByStatementId.get(valueId)?.value;
    if (!value) return { path, geometryAliases: geometryArrays?.resolveGeometryArrayAliasesForValueId(valueId, path), geometryCollection: geometryArrays?.resolveGeometryArrayCollectionForValueId(valueId, path) };
    const bodies = context?.definition.mappedRecordCollectionBodies ?? moduleSemanticAnalysis.mappedRecordCollectionBodies;
    return { value, path, ...(value.kind === "map" ? { mappedBody: bodies.find(body => body.binderId === value.binderId) } : {}) };
  };

  const exportAliasFor = (path: readonly string[], exported: Extract<ResolvedModuleExport, { kind: "geometry" }>): GeometryAlias | undefined => {
    if (exported.sourceSlot?.geometryOperand) {
      if (exported.backingTarget?.kind === "collectionIndex") {
        // This is the actual authored slot's read program, not a fallback
        // occurrence for a declaration that was never created.
        return { kind: "value", occurrence: { sourceStatementId: exported.exportedStatementId, instancePath: [...path] },
          geometryType: exported.interfaceType === "point" ? "point" : "line", interfaceType: exported.interfaceType };
      }
      return exported.backingTarget && sourceAliasForTarget(exported.backingTarget, path, contextsByPath, moduleMaterialization,
        exportsByPath, rootRecordValuesByStatementId, recordCollectionLookup);
    }
    // An indexed value must retain its declaration's lazy program and caller-
    // bound selector. It cannot be flattened to a static geometry alias.
    if (exported.backingTarget && exported.backingTarget.kind !== "collectionIndex") {
      const alias = sourceAliasForTarget(exported.backingTarget, path, contextsByPath, moduleMaterialization, exportsByPath, rootRecordValuesByStatementId, recordCollectionLookup);
      if (alias && alias.kind !== "collectionIndex") return alias;
    }
    if (!exported.category && (exported.interfaceType === "point" || exported.interfaceType === "line" || exported.interfaceType === "path")) {
      return {
        kind: "value",
        occurrence: { sourceStatementId: exported.exportedStatementId, instancePath: [...path] },
        geometryType: exported.interfaceType === "point" ? "point" : "line",
        interfaceType: exported.interfaceType
      };
    }
    const entry = runtimeEntryForBody(moduleMaterialization, path, exported.exportedStatementId);
    const kind = geometryKindOfCategory(exported.category, exported.interfaceType);
    if (!entry || !kind) return undefined;
    return kind === "point"
      ? { kind: "point", anchor: referenceAnchor(entry.runtimeElementId) }
      : { kind: "line", elementId: entry.runtimeElementId, interfaceType: exported.interfaceType === "line" ? "line" : "path" };
  };

  const register = (instance: import("./moduleSemanticTypes").ModuleInstanceSemantic, parentPath: readonly string[]): InstanceContext | undefined => {
    const path = moduleRuntimeContext
      ? moduleRuntimeContext.runtimePathForInstance(parentPath, instance)
      : [...parentPath, instance.statementId];
    const key = pathKey(path);
    const existing = contextsByPath.get(key);
    if (existing) return existing;
    if (!instance?.callee) return undefined;
    const instanceDocumentId = instance.identity?.documentId ?? instance.documentId ?? moduleRuntimeContext?.rootDocumentId;
    const definition = moduleRuntimeContext
      ? moduleRuntimeContext.definitionFor(instance.callee.definitionIdentity) ?? moduleSemanticAnalysis.definitionsByStatementId.get(instance.callee.definitionStatementId)
      : moduleSemanticAnalysis.definitionsByStatementId.get(instance.callee.definitionStatementId);
    if (!definition) return undefined;
    const definitionDocumentId = definition.identity?.documentId ?? definition.documentId ?? instance.callee.definitionIdentity?.documentId ?? moduleRuntimeContext?.rootDocumentId;
    const context: InstanceContext = {
      path,
      instanceStatementId: instance.statementId,
      instanceDocumentId,
      definitionStatementId: definition.statementId,
      definitionDocumentId,
      instance,
      definition,
      aliases: new Map(),
      ...(instance.parameterBindings.some(binding => binding.value?.kind === "instanceView") ? {
        siblingPathForViewArgument: (binding: Extract<ModuleArgumentSemantic, { kind: "instanceView" }>) => {
          if (!moduleRuntimeContext) return [...parentPath, binding.instanceStatementId];
          const sibling = moduleRuntimeContext.instanceFor(binding.instanceIdentity);
          return sibling ? moduleRuntimeContext.runtimePathForInstance(parentPath, sibling) : undefined;
        }
      } : {})
    };
    contextsByPath.set(key, context);
    const exportEntries = new Map<string, ExportEntry>();
    exportsByPath.set(key, exportEntries);
    const populateExports = () => {
      exportEntries.clear();
      for (const exported of definition.exports) {
        if (exported.kind !== "geometry") continue;
        const alias = exportAliasFor(path, exported);
        if (alias) exportEntries.set(exported.name, { exported, alias });
      }
    };
    populateExports();
    for (const parameter of definition.parameters) {
      if (!moduleRuntimeGeometryKindOf(parameter.type)) continue;
      const binding = instance.parameterBindings.find((candidate) => candidate.parameterIndex === parameter.parameterIndex);
      if (binding?.value?.kind !== "geometry") continue;
      const instanceStatement = moduleRuntimeContext?.documentFor(instanceDocumentId)?.statements[instance.statementIndex] ?? statements[instance.statementIndex];
      const alias = lowerReference(binding.value.reference, parentPath, instanceStatement, contextsByPath, moduleMaterialization, exportsByPath, rootRecordValuesByStatementId, recordCollectionLookup);
      if (alias) (context.aliases as Map<number, GeometryAlias>).set(parameter.parameterIndex,
        alias.kind === "forGroupOccurrence" && !alias.bindingInstancePath
          ? { ...alias, bindingInstancePath: path }
          : alias);
    }
    for (const body of definition.bodyStatements) {
      if (body.statementKind !== "moduleInstance") continue;
      const definitionAnalysis = moduleRuntimeContext?.analysisFor(definitionDocumentId) ?? moduleSemanticAnalysis;
      const nested = definitionAnalysis.instancesByStatementId.get(body.statementId);
      if (nested) register(nested, path);
    }
    populateExports();
    return context;
  };

  for (const instance of moduleSemanticAnalysis.instances) {
    if (instance.callerModuleDefinitionStatementId === null) register(instance, []);
  }

  const resolveRootAuthoredDrawableMember = (
    statementIndex: number,
    receiver: DslReferencePath,
    memberName: string
  ): ElementId | null => {
    if (!sourceNamespace || !statements[statementIndex] || moduleOwnerIndexOf(statements, statementIndex) !== null ||
        (moduleRuntimeContext && !moduleRuntimeContext.valid)) return null;
    const source = resolveSourceLexicalPath(sourceNamespace, statementIndex, receiver, { authoredRolePath: true });
    if (source.kind !== "resolved" || source.declaration.kind !== "moduleInstance" ||
        source.declaration.statementIndex >= statementIndex) return null;
    const instance = moduleSemanticAnalysis.instancesByStatementId.get(source.declaration.statementId);
    if (!instance?.callee || instance.statementIndex !== source.declaration.statementIndex ||
        instance.callerModuleDefinitionStatementId !== null) return null;
    const path = moduleRuntimeContext ? moduleRuntimeContext.runtimePathForInstance([], instance) : [instance.statementId];
    const context = contextsByPath.get(pathKey(path));
    const entry = exportsByPath.get(pathKey(path))?.get(memberName);
    // The regular export table is already scoped and public-only. Do not
    // silently turn an abstract/forwarded value or an indexed export into a
    // concrete drawable just because a model element has the same name.
    if (context?.instance !== instance || !entry?.exported.category || entry.exported.backingTarget) return null;
    const id = entry.alias.kind === "line" ? entry.alias.elementId :
      entry.alias.kind === "point" && entry.alias.anchor.mode === "reference" ? entry.alias.anchor.pointId : null;
    if (!id) return null;
    const origin = moduleMaterialization.originByRuntimeElementId.get(id);
    const actualPath = origin?.runtimeInstancePath ?? origin?.instancePath;
    if (origin?.kind !== "moduleBody" || origin.sourceStatementId !== entry.exported.exportedStatementId ||
        actualPath?.length !== path.length || !path.every((part, i) => part === actualPath[i])) return null;
    const identity = entry.exported.exportedIdentity;
    return !identity || origin.sourceDocumentId === identity.documentId ? id : null;
  };

  // Layout uses an input as an evaluation dependency only. Keep this proof
  // separate from drawable-member lookup, which must never grant ownership
  // of a caller's point to the Module or its public export.
  const resolveRootPointInputExport: NonNullable<ModuleGeometryRuntimeCompilation["resolveRootPointInputExport"]> = (
    statementIndex, receiver, memberName
  ) => {
    if (!sourceNamespace || !statements[statementIndex] || moduleOwnerIndexOf(statements, statementIndex) !== null ||
        (moduleRuntimeContext && !moduleRuntimeContext.valid)) return null;
    const ordinaryRootScope = (index: number) => {
      let parent = statements[index]?.enclosing;
      while (parent) {
        const group = statements[parent.statementIndex];
        if (parent.branch !== "then" || group?.kind !== "namespace") return false;
        parent = group.enclosing;
      }
      return true;
    };
    const source = resolveSourceLexicalPath(sourceNamespace, statementIndex, receiver, { authoredRolePath: true });
    if (source.kind !== "resolved" || source.declaration.kind !== "moduleInstance" ||
        source.declaration.statementIndex >= statementIndex) return null;
    const instance = moduleSemanticAnalysis.instancesByStatementId.get(source.declaration.statementId);
    if (!instance?.callee || instance.calleeResolution !== "resolved" || instance.statementIndex !== source.declaration.statementIndex ||
        instance.callerModuleDefinitionStatementId !== null || !ordinaryRootScope(instance.statementIndex) ||
        source.declaration.statement.kind !== "moduleInstance" || source.declaration.statement.calculationOnly) return null;
    const path = moduleRuntimeContext ? moduleRuntimeContext.runtimePathForInstance([], instance) : [instance.statementId];
    const context = contextsByPath.get(pathKey(path));
    const entry = exportsByPath.get(pathKey(path))?.get(memberName);
    const exported = entry?.exported;
    const slot = exported?.sourceSlot;
    if (context?.instance !== instance || exported?.interfaceType !== "point" || !slot ||
        entry?.alias.kind !== "point" || entry.alias.anchor.mode !== "reference" ||
        entry.alias.stagePath?.some(part => part !== "final") ||
        entry.alias.anchor.stagePath?.some(part => part !== "final")) return null;
    const parameter = directGeometryParameterForExport(context.definition, slot);
    if (!parameter || parameter.valueType?.kind !== "point" || exported.backingTarget?.kind !== "parameter" || exported.backingTarget.parameterIndex !== parameter.parameterIndex ||
        exported.backingTarget.definitionStatementId !== context.definitionStatementId) return null;
    if (moduleRuntimeContext && (instance.identity?.documentId !== moduleRuntimeContext.rootDocumentId ||
        instance.callee.definitionIdentity?.documentId !== context.definitionDocumentId ||
        instance.callee.definitionIdentity?.localIdentity !== context.definitionStatementId ||
        exported.exportedIdentity?.documentId !== context.definitionDocumentId ||
        exported.exportedIdentity?.localIdentity !== exported.exportedStatementId)) return null;

    const binding = instance.parameterBindings.find(candidate => candidate.parameterIndex === parameter.parameterIndex);
    const input = binding?.value?.kind === "geometry" ? binding.value.reference : undefined;
    const target = input?.target;
    if (binding?.state !== "supplied" || input?.resolution !== "resolved" ||
        target?.kind !== "sourceGeometry" || target.geometryKind !== "point" || target.pointKey ||
        target.stagePath?.some(part => part !== "final") ||
        (moduleRuntimeContext && target.identity?.documentId !== moduleRuntimeContext.rootDocumentId)) return null;
    const at = target.statementIndex;
    const author = statements[at];
    const id = moduleMaterialization.elementIdBySourceStatementIndex.get(at);
    const declaration = sourceNamespace.allDeclarations.find(item => item.statementIndex === at &&
      item.statementId === target.statementId && item.kind === "geometry");
    if (author?.kind !== "element" || author.category !== "point" || author.extractPart || !author.nameSpan ||
        !ordinaryRootScope(at) || declaration?.statement !== author ||
        stableStatementIdByIndex.get(at) !== target.statementId ||
        !id || id !== entry.alias.anchor.pointId || moduleMaterialization.originByRuntimeElementId.has(id)) return null;
    const calls = moduleMaterialization.executionStatements.filter(row => {
      const origin = row.origin;
      const actualPath = origin?.runtimeInstancePath ?? origin?.instancePath;
      return origin?.kind === "moduleInstance" && origin.sourceStatementId === instance.statementId &&
        row.sourceStatementIndex === instance.statementIndex && origin.moduleDefinitionStatementId === context.definitionStatementId &&
        (!moduleRuntimeContext || origin.sourceDocumentId === moduleRuntimeContext.rootDocumentId &&
          origin.moduleDefinitionDocumentId === context.definitionDocumentId) &&
        actualPath?.length === path.length && path.every((part, index) => part === actualPath[index]);
    });
    return calls.length === 1
      ? { pointId: id, instanceId: calls[0]!.runtimeElementId, exportedStatementId: exported.exportedStatementId }
      : null;
  };

  const geometryArrayRuntime = geometryArrays = buildModuleGeometryArrayRuntime({
    statements,
    stableStatementIdByIndex,
    moduleSemanticAnalysis,
    moduleMaterialization,
    contextsByPath,
    exportsByPath,
    moduleRuntimeContext,
    rootRecordValuesByStatementId,
    recordCollectionLookup,
    sourceNamespace
  });
  for (const context of contextsByPath.values()) {
    const instance = moduleRuntimeContext?.instanceFor({
      documentId: context.instanceDocumentId!,
      localIdentity: context.instanceStatementId
    }) ?? moduleSemanticAnalysis.instancesByStatementId.get(context.instanceStatementId);
    if (!instance) continue;
    for (const parameter of context.definition.parameters) {
      const binding = instance.parameterBindings.find((candidate) => candidate.parameterIndex === parameter.parameterIndex);
      const reference = binding?.value?.kind === "geometry" ? binding.value.reference : null;
      if (reference?.target?.kind !== "collectionIndex") continue;
      const indexedTarget = reference.target.expectedGeometryKind === "point"
        ? (() => {
            const target = geometryArrayRuntime.resolvePointReferenceAt(reference.source, instance.statementIndex, context.path.slice(0, -1), reference.target);
            if (!target) return undefined;
            if (target && "target" in target) {
              return { kind: "collectionIndex" as const, target: target.target, members: target.members, ...(target.value ? { value: target.value } : {}) } satisfies GeometryAlias;
            }
            if (target && "kind" in target) {
              return target.kind === "geometryValueMapPending"
                ? {
                    kind: "mappedValue" as const,
                    occurrence: target.occurrence,
                    geometryType: target.geometryType === "path" ? "line" as const : target.geometryType,
                    interfaceType: target.declaredInterfaceType,
                    source: target.source,
                    mapValueId: target.mapValueId,
                    binderId: target.binderId,
                    executionPosition: target.executionPosition,
                    ...(target.pointKey ? { pointKey: target.pointKey } : {})
                  }
                : undefined;
            }
            return target ? { kind: "point" as const, anchor: target } : undefined;
          })()
        : (() => {
            const resolved = geometryArrayRuntime.resolveLineReferenceTargetAt(reference.source, instance.statementIndex, context.path.slice(0, -1), reference.target);
            if (!resolved) return undefined;
            if ("target" in resolved) return { kind: "collectionIndex" as const, target: resolved.target, members: resolved.members, ...(resolved.value ? { value: resolved.value } : {}) } satisfies GeometryAlias;
            if (resolved.kind === "drawable") return {
              kind: "line" as const,
              elementId: resolved.elementId,
              interfaceType: resolved.geometryType === "line" ? "line" as const : "path" as const,
              ...(resolved.stagePath ? { stagePath: resolved.stagePath } : {})
            };
            if (resolved.kind === "geometryValueMapPending") {
              return {
                kind: "mappedValue" as const,
                occurrence: resolved.occurrence,
                geometryType: resolved.geometryType === "path" ? "line" as const : resolved.geometryType,
                interfaceType: resolved.declaredInterfaceType,
                source: resolved.source,
                mapValueId: resolved.mapValueId,
                binderId: resolved.binderId,
                executionPosition: resolved.executionPosition,
                ...(resolved.pointKey ? { pointKey: resolved.pointKey } : {})
              };
            }
            if (resolved.kind !== "geometryValue") return undefined;
            return {
              kind: "value" as const,
              occurrence: resolved.occurrence,
              geometryType: resolved.geometryType === "path" ? "line" as const : resolved.geometryType,
              interfaceType: resolved.geometryType
            };
          })();
      if (indexedTarget) (context.aliases as Map<number, GeometryAlias>).set(parameter.parameterIndex, indexedTarget);
    }
  }

  diagnostics.push(...geometryArrayRuntime.diagnostics);

  const definitionForInstance = (instanceStatementId: string) => {
    const childInstance = moduleSemanticAnalysis.instancesByStatementId.get(instanceStatementId);
    return childInstance?.callee
      ? moduleSemanticAnalysis.definitionsByStatementId.get(childInstance.callee.definitionStatementId)
      : undefined;
  };

  // The diagnostic span is authored at the reference site, not in the
  // document defining the export. Never project a dependency's local index
  // through the root's source map.
  const rootDiagnosticIndex = (
    documentId: InstanceContext["instanceDocumentId"],
    statement: DslStatement,
    index: number
  ): number | undefined =>
    (!moduleRuntimeContext || documentId === moduleRuntimeContext.rootDocumentId) &&
    statements[index] === statement
      ? index
      : undefined;

  const collectExportDiagnostic = (
    diagnostic: DslDiagnostic | null,
    memberSpan: { start: number; end: number },
    rootStatementIndex: number | undefined
  ): void => {
    if (!diagnostic) return;
    diagnostics.push(rootStatementIndex === undefined
      ? diagnostic
      : { ...diagnostic, logicalSpan: memberSpan, statementIndex: rootStatementIndex });
  };

  const validateDeferred = (
    statement: DslStatement,
    target: Extract<ModuleGeometrySourceTarget, { kind: "deferredModuleExport" }>,
    currentPath: readonly string[],
    rootStatementIndex: number | undefined
  ) => {
    const targetInstance = moduleRuntimeContext?.instanceFor(target.instanceIdentity) ?? moduleSemanticAnalysis.instancesByStatementId.get(target.instanceStatementId);
    const definition = targetInstance?.callee
      ? moduleRuntimeContext?.definitionFor(targetInstance.callee.definitionIdentity) ?? moduleSemanticAnalysis.definitionsByStatementId.get(targetInstance.callee.definitionStatementId)
      : definitionForInstance(target.instanceStatementId);
    const child = [...contextsByPath.values()].find((candidate) =>
      candidate.path.length === currentPath.length + 1 &&
      currentPath.every((part, index) => candidate.path[index] === part) &&
      candidate.instanceStatementId === target.instanceStatementId &&
      (!target.instanceIdentity || candidate.instanceDocumentId === target.instanceIdentity.documentId)
    );
    const entry = child ? exportsByPath.get(pathKey(child.path))?.get(target.exportName) : undefined;
    const targetStatements = definition?.documentId
      ? moduleRuntimeContext?.documentFor(definition.documentId)?.statements ?? statements
      : statements;
    const diagnostic = diagnosticForExport(statement, target, definition, targetStatements, entry);
    collectExportDiagnostic(diagnostic, target.memberSpan, rootStatementIndex);
  };

  const validateDeferredNamespace = (
    statement: DslStatement,
    target: Extract<ModuleGeometryPropertySourceTarget, { kind: "deferredModuleExportProperty" }>,
    currentPath: readonly string[],
    rootStatementIndex: number | undefined
  ) => {
    const targetInstance = moduleRuntimeContext?.instanceFor(target.instanceIdentity) ?? moduleSemanticAnalysis.instancesByStatementId.get(target.instanceStatementId);
    const definition = targetInstance?.callee
      ? moduleRuntimeContext?.definitionFor(targetInstance.callee.definitionIdentity) ?? moduleSemanticAnalysis.definitionsByStatementId.get(targetInstance.callee.definitionStatementId)
      : definitionForInstance(target.instanceStatementId);
    const child = [...contextsByPath.values()].find((candidate) =>
      candidate.path.length === currentPath.length + 1 &&
      currentPath.every((part, index) => candidate.path[index] === part) &&
      candidate.instanceStatementId === target.instanceStatementId &&
      (!target.instanceIdentity || candidate.instanceDocumentId === target.instanceIdentity.documentId)
    );
    const entry = child ? exportsByPath.get(pathKey(child.path))?.get(target.exportName) : undefined;
    const targetStatements = definition?.documentId
      ? moduleRuntimeContext?.documentFor(definition.documentId)?.statements ?? statements
      : statements;
    const diagnostic = diagnosticForExportNamespace(statement, target, definition, targetStatements, entry);
    collectExportDiagnostic(diagnostic, target.memberSpan, rootStatementIndex);
  };

  const validateReference = (
    statement: DslStatement,
    reference: ModuleGeometryReferenceSemantic,
    currentPath: readonly string[],
    rootStatementIndex: number | undefined
  ) => {
    if (reference.target?.kind !== "deferredModuleExport") return;
    if (geometryArrayRuntime.acceptsDeferredLineListExport(reference, currentPath)) return;
    validateDeferred(statement, reference.target, currentPath, rootStatementIndex);
  };

  // Ownership belongs to the module definition, not to a particular
  // materialized instance. Apply this once even when a definition is not yet
  // instantiated; repeated calls must not duplicate the same source error.
  const mutationDefinitions = moduleRuntimeContext
    ? [...moduleRuntimeContext.documentsById.values()].flatMap((document) => document.moduleSemanticAnalysis.definitions)
    : moduleSemanticAnalysis.definitions;
  for (const definition of mutationDefinitions) {
    for (const body of definition.bodyStatements) {
      const statement = moduleRuntimeContext?.documentFor(definition.documentId)?.statements[body.statementIndex] ?? statements[body.statementIndex];
      if (statement) diagnostics.push(...moduleMutationOwnershipDiagnostics(statement, body));
    }
  }

  for (const context of contextsByPath.values()) {
    const instance = moduleRuntimeContext?.instanceFor({
      documentId: context.instanceDocumentId!,
      localIdentity: context.instanceStatementId
    }) ?? moduleSemanticAnalysis.instancesByStatementId.get(context.instanceStatementId);
    if (!instance) continue;
    const instanceStatements = moduleRuntimeContext?.documentFor(context.instanceDocumentId)?.statements ?? statements;
    const instanceStatement = instanceStatements[instance.statementIndex];
    if (instanceStatement) {
      const index = rootDiagnosticIndex(context.instanceDocumentId, instanceStatement, instance.statementIndex);
      for (const binding of instance.parameterBindings) {
        if (binding.value?.kind === "geometry") {
          validateReference(instanceStatement, binding.value.reference, context.path.slice(0, -1), index);
        }
      }
    }
    const definitionStatements = moduleRuntimeContext?.documentFor(context.definitionDocumentId)?.statements ?? statements;
    for (const body of context.definition.bodyStatements) {
      const statement = definitionStatements[body.statementIndex];
      if (!statement) continue;
      const index = rootDiagnosticIndex(context.definitionDocumentId, statement, body.statementIndex);
      for (const site of body.geometryReferences) validateReference(statement, site.reference, context.path, index);
      for (const site of body.scalarExpressions) {
        for (const property of site.expression.geometryProperties) {
          if (property.target?.kind === "deferredModuleExportProperty") {
            validateDeferredNamespace(statement, property.target, context.path, index);
          }
        }
      }
    }
  }

  const entrySites = (entry: MaterializedExecutionStatement): readonly ModuleGeometryReferenceSite[] => {
    const definition = entry.origin?.moduleDefinitionStatementId
      ? moduleRuntimeContext?.definitionFor(entry.origin.moduleDefinitionIdentity) ?? moduleSemanticAnalysis.definitionsByStatementId.get(entry.origin.moduleDefinitionStatementId)
      : undefined;
    const body = definition?.bodyStatements.find((candidate) => candidate.statementId === entry.sourceStatementId);
    return body?.geometryReferences ?? moduleSemanticAnalysis.rootGeometryReferencesByStatementId.get(entry.sourceStatementId) ?? [];
  };
  for (const entry of moduleMaterialization.executionStatements) {
    if (entry.type === "moduleInstance") continue;
    const sites = entrySites(entry);
    const baseResolver = resolverForBody({
      statement: entry.statement,
      sites,
      stagedAuthoredMembers: moduleSemanticAnalysis.stagedRootScalarReferenceRoles,
      currentPath: entry.runtimeInstancePath ?? entry.instancePath,
      statementIndex: entry.sourceStatementIndex,
      contextsByPath,
      materialization: moduleMaterialization,
    exportsByPath,
    rootRecordValuesByStatementId,
    recordCollectionLookup,
    resolveLineReferenceTargetAt: geometryArrayRuntime.resolveLineReferenceTargetAt,
    resolveLineCollectionAt: geometryArrayRuntime.resolveLineReferenceList,
      resolvePointReferenceAt: geometryArrayRuntime.resolvePointReferenceAt
    });
    const resolveAnchor = baseResolver.resolveAnchor!;
    const targetsForElement = new Map<string, RuntimeGeometryInputTarget | readonly RuntimeGeometryInputTarget[]>();
    resolversByRuntimeElementId.set(entry.runtimeElementId, {
      ...baseResolver,
      resolveAnchor: (...args) => {
        const resolved = resolveAnchor(...args);
        if (entry.origin?.kind === "moduleBody" && "mode" in resolved && resolved.mode === "geometryValue") {
          return {
            kind: "geometryValue",
            occurrence: resolved.occurrence,
            geometryType: "point",
            ...(resolved.pointKey ? { pointKey: resolved.pointKey } : {}),
            ...(resolved.stagePath ? { stagePath: resolved.stagePath } : {})
          };
        }
        return resolved;
      },
      recordGeometryInputTarget: (_elementId, parameterKey, target) => {
        targetsForElement.set(parameterKey, appendGeometryInputTargets(targetsForElement.get(parameterKey), target));
        const sourceTargets = geometryInputTargetSourcesByRuntimeElementId.get(entry.runtimeElementId) ?? new Map();
        sourceTargets.set(parameterKey, appendGeometryInputTargets(sourceTargets.get(parameterKey), target));
        geometryInputTargetSourcesByRuntimeElementId.set(entry.runtimeElementId, sourceTargets);
        const isEvaluableTarget = (candidate: RuntimeGeometryInputTarget) =>
          candidate.kind === "drawable" ||
          candidate.kind === "geometryCarry" ||
          candidate.kind === "geometryValue" ||
          candidate.kind === "geometryValueMap" ||
          candidate.kind === "coordinate";
        if (isTargetList(target) ? target.every(isEvaluableTarget) : isEvaluableTarget(target)) {
          geometryInputTargetsByRuntimeElementId.set(entry.runtimeElementId, targetsForElement as Map<string, GeometryInputTarget | readonly GeometryInputTarget[]>);
        }
      },
      resolveLineReferenceList: (token, index, line, diagnostics, currentElement, sourceSpan) => baseResolver.resolveLineReferenceList?.(
        token,
        index,
        line,
        diagnostics,
        currentElement,
        sourceSpan
      ) ?? geometryArrayRuntime.resolveLineReferenceList(
        token,
        entry.sourceStatementIndex,
        entry.runtimeInstancePath ?? entry.instancePath
      ),
      resolvePointReferenceList: (token) => geometryArrayRuntime.resolvePointReferenceList(
        token,
        entry.sourceStatementIndex,
        entry.runtimeInstancePath ?? entry.instancePath
      )
    });
  }

  for (const [statementIndex, statement] of statements.entries()) {
    const statementId = stableStatementIdByIndex.get(statementIndex);
    const sites = statementId ? moduleSemanticAnalysis.rootGeometryReferencesByStatementId.get(statementId) : undefined;
    if (!sites) continue;
    for (const site of sites) validateReference(statement, site.reference, [], statementIndex);
  }

  const resolvePropertyTarget = (
    target: ModuleGeometryPropertySourceTarget,
    instancePath: readonly string[],
    elementsById: ReadonlyMap<ElementId, CadElement>,
    preserve?:ImmutableAliasPreservation
  ): ModuleGeometryPropertyRuntimeTarget | undefined => {
    if (target.kind === "instanceViewMemberProperty") {
      const alias = sourceAliasForTarget(target.member, instancePath, contextsByPath, moduleMaterialization, exportsByPath,
        rootRecordValuesByStatementId, recordCollectionLookup, preserve);
      return alias ? propertyForAlias(alias, target.property, elementsById) : undefined;
    }
    if (target.kind === "constructionInputScalarSlot") return undefined;
    if (target.kind === "geometryCarry") {
      return {
        kind: "carry",
        bindingId: moduleCarryBindingIdFor(instancePath, target.bindingId),
        property: target.property,
        ...(target.pointKey ? { pointKey: target.pointKey } : {}),
        targetSourceOrder: target.statementIndex
      };
    }
    if (target.kind === "recordField") {
      if (!target.property) return undefined;
      const fieldTarget: ModuleGeometrySourceTarget = {
        kind: "recordFieldValue",
        record: target.record,
        field: target.field,
        fieldName: target.fieldName,
        valueType: target.valueType,
        ...(target.fieldPath ? { fieldPath: target.fieldPath } : {}),
        ...(target.collectionIndex !== undefined ? { collectionIndex: target.collectionIndex } : {})
      };
      const alias = sourceAliasForTarget(fieldTarget, instancePath, contextsByPath, moduleMaterialization, exportsByPath, rootRecordValuesByStatementId, recordCollectionLookup, preserve);
      return alias ? propertyForAlias(alias, target.property, elementsById) : undefined;
    }
    if (
      target.kind === "collectionValueLength" ||
      target.kind === "collectionParameterLength" ||
      target.kind === "deferredModuleCollectionExportLength"
    ) return undefined;
    // Indexed geometry-property reads stay in the scalar-property pipeline.
    // Their collection target is lowered with the enclosing Module instance
    // so the runtime can retain its scoped collection identity and typed index.
    if (target.kind === "geometryCollectionIndexProperty") return undefined;
    if (target.kind === "geometryValueForBinder") {
      return {
        kind: "binder",
        binderId: target.binderId,
        property: target.property,
        ...(target.pointKey ? { pointKey: target.pointKey } : {}),
        targetSourceOrder: -1,
        ...(target.stagePath ? { stagePath: target.stagePath } : {})
      };
    }
    if (target.kind === "forGroupOccurrenceProperty") {
      const geometryKind = target.category === "point" ? "point" : "line";
      const baseTarget: Extract<ModuleGeometrySourceTarget, { kind: "forGroupOccurrence" }> = {
        kind: "forGroupOccurrence",
        statementId: target.statementId,
        statementIndex: target.statementIndex,
        category: target.category,
        geometryKind,
        expectedGeometryKind: geometryKind,
        index: target.index,
        source: "",
        referenceSpan: { start: 0, end: 0 },
        nameSpan: { start: 0, end: 0 },
        ...(target.occurrenceIndexSpan ? { occurrenceIndexSpan: target.occurrenceIndexSpan } : {}),
        ...(target.occurrenceRange ? { occurrenceRange: target.occurrenceRange } : {}),
        ...(target.pointKey ? { pointKey: target.pointKey } : {}),
        ...(target.stagePath ? { stagePath: target.stagePath } : {}),
        ...(target.identity ? { identity: target.identity } : {})
      };
      const alias = sourceAliasForTarget(baseTarget, instancePath, contextsByPath, moduleMaterialization, exportsByPath, rootRecordValuesByStatementId, recordCollectionLookup, preserve);
      return alias ? propertyForAlias(alias, target.property, elementsById) : undefined;
    }
    const baseTarget: ModuleGeometrySourceTarget = target.kind === "parameterProperty"
      ? { ...target, kind: "parameter" }
      : target.kind === "sourceGeometryProperty"
        ? { ...target, kind: "sourceGeometry", geometryKind: target.category === "point" ? "point" : "line" }
        : target.kind === "geometryValueProperty"
          ? {
              kind: "geometryValue",
              statementId: target.statementId,
              statementIndex: target.statementIndex,
              declaredInterfaceType: target.declaredInterfaceType,
              backingTarget: null,
              ownerModuleDefinitionStatementId: target.ownerModuleDefinitionStatementId,
              ownerModuleDefinitionStatementIndex: target.ownerModuleDefinitionStatementIndex,
              ...(target.pointKey ? { pointKey: target.pointKey } : {}),
              ...(target.stagePath ? { stagePath: target.stagePath } : {}),
              ...(target.identity ? { identity: target.identity } : {})
            }
        : { ...target, kind: "deferredModuleExport", expectedGeometryKind: "line" };
    if (target.kind === "deferredModuleExportProperty" && baseTarget.kind === "deferredModuleExport") {
      // The executable alias may point back into the caller. A property read
      // must retain the exact public instance occurrence as well as the
      // backing value/stage; it is not an ownership claim on that drawable.
      const exactInstance = target.instanceIdentity ? moduleRuntimeContext?.instanceFor(target.instanceIdentity) : undefined;
      if (moduleRuntimeContext && target.instanceIdentity && !exactInstance) return undefined;
      const path = exactInstance && moduleRuntimeContext
        ? moduleRuntimeContext.runtimePathForInstance(instancePath, exactInstance) : undefined;
      const binding = boundModuleGeometryExport(baseTarget, instancePath, contextsByPath, exportsByPath, path);
      if (!binding) return undefined;
      const exported = binding.exported;
      if (target.exportedIdentity && (exported.exportedIdentity?.documentId !== target.exportedIdentity.documentId ||
          exported.exportedIdentity?.localIdentity !== target.exportedIdentity.localIdentity)) return undefined;
      // A value forwarding a caller parameter lacks an owned drawable
      // prerequisite. Keep the authored value receipt for this route only.
      // Generated and owned drawable exports already have their distinct
      // ordered prerequisite carriers, including future-iteration checks.
      let forwarded = exported.backingTarget;
      const chain = new Set<string>();
      while (forwarded?.kind==="geometryValue" && forwarded.backingTarget) {
        if (chain.has(forwarded.statementId)) return undefined;
        chain.add(forwarded.statementId);
        forwarded = forwarded.backingTarget;
      }
      if (exported.backingTarget?.kind === "geometryValue" && forwarded?.kind === "parameter") {
        const retention = preserve ?? { state: { encountered: false, invalid: false }, seen: new Set<string>() };
        const alias = sourceAliasForTarget(baseTarget, instancePath, contextsByPath, moduleMaterialization,
          exportsByPath, rootRecordValuesByStatementId, recordCollectionLookup, retention);
        return alias && !retention.state.invalid ? propertyForAlias(alias, target.property, elementsById) : undefined;
      }
      // A direct required geometry-input export already has an authored
      // operand slot. Preserve that read-only value occurrence, not a fake
      // module-owned drawable nor a globally remapped export alias.
      const context = contextsByPath.get(pathKey(binding.instancePath));
      const slot = exported.sourceSlot;
      if (exported.backingTarget?.kind === "parameter" && context && slot &&
          directGeometryParameterForExport(context.definition, slot)) {
        const value: GeometryAlias = { kind: "value",
          occurrence: { sourceStatementId: exported.exportedStatementId, instancePath: [...binding.instancePath] },
          geometryType: exported.interfaceType === "point" ? "point" : "line", interfaceType: exported.interfaceType };
        const alias = lowerAliasWithPointKey(lowerAliasWithStagePath(value, target.stagePath), target.pointKey);
        return alias ? propertyForAlias(alias, target.property, elementsById) : undefined;
      }
    }
    const alias = sourceAliasForTarget(baseTarget, instancePath, contextsByPath, moduleMaterialization, exportsByPath, rootRecordValuesByStatementId, recordCollectionLookup, preserve);
    return alias ? propertyForAlias(alias, target.property, elementsById) : undefined;
  };

  const pointAliasForReference = (
    reference: ModuleGeometryReferenceSemantic, instancePath: readonly string[]
  ) => {
    if (!reference.target) return undefined;
    const alias = sourceAliasForTarget(reference.target, instancePath, contextsByPath, moduleMaterialization,
      exportsByPath, rootRecordValuesByStatementId, recordCollectionLookup);
    return alias?.kind === "point" ? alias : undefined;
  };

  const coordinateAliasForReference: NonNullable<ModuleGeometryRuntimeCompilation["coordinateAliasForReference"]> = (reference, instancePath) => {
    const alias = pointAliasForReference(reference, instancePath);
    return alias?.coordinate && alias.coordinatePath
      ? { coordinate: alias.coordinate, path: alias.coordinatePath } : undefined;
  };

  const coordinateForReference = (reference: ModuleGeometryReferenceSemantic, instancePath: readonly string[]) =>
    reference.coordinate ?? pointAliasForReference(reference, instancePath)?.coordinate;

  const resolveBuiltinTarget = (
    target: ModuleGeometrySourceTarget,
    instancePath: readonly string[],
    expectedGeometryType: ModuleGeometryInterfaceType
  ): ModuleGeometryBuiltinRuntimeTarget | undefined => {
    const carry = geometryCarrySourceForTarget(target, instancePath, contextsByPath);
    if (carry) {
      const isPointProjection = Boolean(carry.pointKey && expectedGeometryType === "point");
      const projectedType = isPointProjection ? "point" : carry.geometryKind;
      if (!isModuleGeometryInterfaceAssignable(projectedType, expectedGeometryType)) return undefined;
      return {
        kind: "geometryCarry",
        bindingId: moduleCarryBindingIdFor(carry.instancePath, carry.bindingId),
        // Carry targets retain their carrier type plus pointKey; drawable
        // inputs project to point, while tangent builtins keep the path view.
        geometryType: isPointProjection ? carry.geometryKind : expectedGeometryType,
        ...(carry.pointKey ? { pointKey: carry.pointKey } : {}),
        ...(carry.stagePath ? { stagePath: carry.stagePath } : {})
      };
    }
    const alias = sourceAliasForTarget(target, instancePath, contextsByPath, moduleMaterialization, exportsByPath, rootRecordValuesByStatementId, recordCollectionLookup);
    if (!alias) return undefined;
    if (alias.kind === "collectionIndex") {
      // Selected endpoint fields already carry projected members. Register
      // them as a distinct point collection, never overwrite the raw line
      // collection used by scalar property reads or path arguments.
      const projected = target.kind === "recordFieldValue" && target.pointKey && expectedGeometryType === "point";
      if (!projected && !isModuleGeometryInterfaceAssignable(alias.target.elementInterfaceType, expectedGeometryType)) return undefined;
      return { kind: "collectionIndex", geometryType: expectedGeometryType,
        ...(projected ? { projectionPointKey: target.pointKey } : {}),
        source: { kind: "collectionIndex", target: alias.target, members: alias.members, ...(alias.value ? { value: alias.value } : {}) } };
    }
    if (alias.kind === "forGroupOccurrence") {
      if (!isModuleGeometryInterfaceAssignable(alias.geometryType, expectedGeometryType)) return undefined;
      return {
        kind: "forGroupOccurrence",
        templateElementId: alias.templateElementId,
        targetSourceOrder: alias.targetSourceOrder,
        index: alias.index,
        ...(alias.indexPath ? { indexPath: alias.indexPath } : {}),
        ...(alias.templateOwnerPath ? { templateOwnerPath: alias.templateOwnerPath } : {}),
        geometryType: expectedGeometryType,
        ...(alias.pointKey ? { pointKey: alias.pointKey } : {}),
        ...(alias.stagePath ? { stagePath: alias.stagePath } : {})
      };
    }
    if ((expectedGeometryType === "line" || expectedGeometryType === "path") && alias.kind === "line") {
      return { kind: "drawable", elementId: alias.elementId, geometryType: expectedGeometryType, ...(alias.stagePath ? { stagePath: alias.stagePath } : {}) };
    }
    const isPointProjection = expectedGeometryType === "point" &&
      (alias.kind === "value" || alias.kind === "mappedValue") &&
      alias.geometryType === "point" &&
      Boolean(alias.pointKey);
    if (alias.kind === "value" &&
        (isPointProjection || isModuleGeometryInterfaceAssignable(alias.interfaceType, expectedGeometryType))) {
      return {
        kind: "geometryValue",
        occurrence: alias.occurrence,
        geometryType: expectedGeometryType,
        ...(alias.pointKey ? { pointKey: alias.pointKey } : {}),
        ...(alias.stagePath ? { stagePath: alias.stagePath } : {})
      };
    }
    if (alias.kind === "mappedValue" &&
        (isPointProjection || isModuleGeometryInterfaceAssignable(alias.interfaceType, expectedGeometryType))) {
      return {
        kind: "geometryValue",
        occurrence: alias.occurrence,
        geometryType: expectedGeometryType,
        ...(alias.pointKey ? { pointKey: alias.pointKey } : {}),
        ...(alias.stagePath ? { stagePath: alias.stagePath } : {})
      };
    }
    if (expectedGeometryType === "point" && alias.kind === "point" && alias.anchor.mode === "reference") {
      return { kind: "drawable", elementId: alias.anchor.pointId, geometryType: "point", ...(alias.stagePath ?? alias.anchor.stagePath ? { stagePath: alias.stagePath ?? alias.anchor.stagePath } : {}) };
    }
    if (expectedGeometryType === "point" && alias.kind === "point" && alias.anchor.mode === "derived") {
      return { kind: "drawable", elementId: alias.anchor.elementId, geometryType: "point", pointKey: alias.anchor.pointKey, ...(alias.stagePath ?? alias.anchor.stagePath ? { stagePath: alias.stagePath ?? alias.anchor.stagePath } : {}) };
    }
    // Coordinate aliases intentionally fail closed here:
    // geometry builtins require a concrete runtime geometry element identity.
    return undefined;
  };

  const resolveGeometryCollectionIndexPoint = (
    target: Extract<ModuleGeometrySourceTarget, { kind: "collectionIndex" }>,
    currentPath: readonly string[]
  ) => geometryArrayRuntime.resolveGeometryCollectionIndexPointForValue(target, currentPath);

  const resolveGeometryCollectionIndexLine = (
    target: Extract<ModuleGeometrySourceTarget, { kind: "collectionIndex" }>,
    currentPath: readonly string[]
  ) => geometryArrayRuntime.resolveGeometryCollectionIndexLineForValue(target, currentPath);

  const parameterBindingsByDrawableId = new Map<ElementId, ModuleDrawableParameterBinding[]>();
  const parameterOccurrenceSources: ModuleParameterOccurrence<ForGroupOccurrenceInputTargetSource>[] = [];
  const instanceIdByPath = new Map(moduleMaterialization.executionStatements.flatMap(entry =>
    entry.origin?.kind === "moduleInstance" ? [[pathKey(entry.runtimeInstancePath ?? entry.instancePath), entry.runtimeElementId] as const] : []));
  for (const context of contextsByPath.values()) {
    for (const parameter of context.definition.parameters) {
      const alias = context.aliases.get(parameter.parameterIndex);
      const collection = parameter.valueType?.kind === "array"
        ? geometryArrayRuntime.resolveGeometryArrayAliasesForParameter(context.definitionStatementId, parameter.parameterIndex, context.path)
        : null;
      const aliases = collection ?? (alias ? [alias] : []);
      for (const [index, candidate] of aliases.entries()) {
        const target = geometryInputTargetSourceForAlias(candidate);
        if (target?.kind !== "drawable" && target?.kind !== "forGroupOccurrenceSource") continue;
        let occurrenceBindingKey: string | undefined;
        if (target.kind === "forGroupOccurrenceSource") {
          const instanceId = instanceIdByPath.get(pathKey(
            candidate.kind === "forGroupOccurrence" ? candidate.bindingInstancePath ?? context.path : context.path
          ));
          if (!instanceId) continue;
          occurrenceBindingKey = JSON.stringify([context.path, parameter.parameterIndex, collection ? index : null]);
          parameterOccurrenceSources.push({ bindingKey: occurrenceBindingKey, instanceId, target });
        }
        const ownerId = target.kind === "drawable" ? target.elementId : target.templateElementId;
        const bindings = parameterBindingsByDrawableId.get(ownerId) ?? [];
        bindings.push({
          parameter, instancePath: context.path, geometryType: target.geometryType,
          ...(collection ? { collectionIndex: index } : {}),
          ...(occurrenceBindingKey === undefined ? {} : { occurrenceBindingKey }),
          ...(target.pointKey ? { pointKey: target.pointKey } : {}),
          ...(target.stagePath ? { stagePath: target.stagePath } : {})
        });
        parameterBindingsByDrawableId.set(ownerId, bindings);
      }
    }
  }

  return {
    diagnostics,
    resolversByRuntimeElementId,
    geometryInputTargetsByRuntimeElementId,
    geometryInputTargetSourcesByRuntimeElementId,
    parameterBindingsByDrawableId,
    ...(parameterOccurrenceSources.length ? { parameterOccurrenceSources } : {}),
    compiledLineExport: (path, name) => {
      const entry = exportsByPath.get(pathKey(path))?.get(name);
      if (entry?.alias.kind === "line") return {
        exported: entry.exported, elementId: entry.alias.elementId, stagePath: entry.alias.stagePath
      };
      if (entry?.alias.kind !== "forGroupOccurrence" || entry.alias.geometryType !== "line" ||
          entry.alias.pointKey !== undefined || !entry.alias.indexPath || !entry.alias.templateOwnerPath ||
          moduleMaterialization.executionStatements.length > 20_000) return undefined;
      // Selected-only, bounded lookup of the actual materialized template's parent.
      const templateId = entry.alias.templateElementId;
      const template = moduleMaterialization.executionStatements.find(row => row.runtimeElementId === templateId);
      const loopId = template?.parentGroupId;
      if (template?.type !== "line" || !loopId) return undefined;
      return {
        exported: entry.exported, elementId: entry.alias.templateElementId, stagePath: entry.alias.stagePath,
        generated: { loopId, indexPath: entry.alias.indexPath, templateOwnerPath: entry.alias.templateOwnerPath }
      };
    },
    resolveRootPointInputExport,
    resolveRootAuthoredDrawableMember,
    resolvePropertyTarget,
    resolveImmutableGeometryTarget:(request,instancePath,elementsById)=>{
      const preserve:ImmutableAliasPreservation={state:{encountered:false,invalid:false},seen:new Set()};
      const result=request.kind==="reference"
        ?sourceAliasForTarget(request.target,instancePath,contextsByPath,moduleMaterialization,exportsByPath,
          rootRecordValuesByStatementId,recordCollectionLookup,preserve)
        :resolvePropertyTarget(request.target,instancePath,elementsById,preserve);
      if(preserve.state.invalid)return null;
      if(result?.kind!=="value"&&result?.kind!=="mappedValue")return preserve.state.encountered?null:undefined;
      return {occurrence:result.occurrence,pointKey:result.pointKey,stagePath:result.stagePath,
        interfaceType:"interfaceType" in result?result.interfaceType:undefined,declared:preserve.state.encountered};
    },
    resolveBuiltinTarget,
    resolvePublishedGeometryInput: (target, instancePath) => {
      const binding = "kind" in target&&target.kind==="instanceViewMember"
        ? boundModuleGeometryViewExport(target,instancePath,contextsByPath,exportsByPath)
        : (() => {
          const exactInstance = target.instanceIdentity ? moduleRuntimeContext?.instanceFor(target.instanceIdentity) : undefined;
          if(moduleRuntimeContext && target.instanceIdentity && !exactInstance)return undefined;
          const childPath = exactInstance && moduleRuntimeContext
            ? moduleRuntimeContext.runtimePathForInstance(instancePath,exactInstance) : undefined;
          return boundModuleGeometryExport(target,instancePath,contextsByPath,exportsByPath,childPath);
        })();
      const input = binding && geometryInputTargetSourceForAlias(binding.alias);
      if (!binding || !input) return undefined;
      return { instancePath: binding.instancePath, exported: binding.exported, input,
        ...(binding.alias.kind === "point" && binding.alias.coordinate ? { coordinate: binding.alias.coordinate } : {}) };
    },
    resolveInputTarget: (target, instancePath) => {
      const alias = sourceAliasForTarget(target, instancePath, contextsByPath, moduleMaterialization, exportsByPath, rootRecordValuesByStatementId, recordCollectionLookup);
      const input = alias ? geometryInputTargetSourceForAlias(alias) : null;
      return input?.kind === "collectionIndex" ? { ...input, currentPath: instancePath } : input;
    },
    resolvePointReferenceList: (token, statementIndex, currentPath) => geometryArrayRuntime.resolvePointReferenceList(token, statementIndex, currentPath),
    resolveGeometryCollectionIndexPoint,
    resolveGeometryCollectionIndexLine,
    coordinateForReference,
    coordinateAliasForReference,
    resolveGeometryArrayAliasesForValueId: geometryArrayRuntime.resolveGeometryArrayAliasesForValueId,
    resolveGeometryArrayCollectionForValueId: geometryArrayRuntime.resolveGeometryArrayCollectionForValueId
  };
};
