import { directGeometryParameterForExport } from "./moduleDirectParameterExport";
import { referenceAnchor } from "../model/pointAnchors";
import type { CadElement, ElementId, GeometryInputCollectionNode, GeometryInputTarget, GeometryValueOccurrence, PointAnchor } from "../types/geometry";
import type { DslDiagnostic, DslSpan, DslStatement } from "./dslTypes";
import type { DocumentId } from "../document/multiDocumentPrimitives";
import { authoredNumericLiteralParts } from "./dslNumericLiteralMetadata";
import type { DslGeometryResolverOverrides } from "./dslApplyArgs";
import { materializedRuntimeElementId, materializedRuntimeIdentityKey, type MaterializedExecutionStatement, type ModuleMaterialization } from "./moduleMaterialization";
import { collisionSafeRootRecipeStage, directModuleLineUseStage, ordinaryDirectLineTranslationRecipe, transformationRecipesByOwner, type TransformationRecipe } from "./transformationRecipes";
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

/** Compiler-only evidence for the intentionally narrow direct public line
 * display lane. Shared owner evidence is allocated once per admitted owner;
 * it is not a runtime recipe index or an evaluation/wire input. */
export type DirectPublicLineRecipeIdentity = Readonly<{
  recipeId:string; sourceStatementId:string; sourceStatementIndex:number;
  documentId?:DocumentId; runtimeInstancePath?:readonly string[];
}>;
export type DirectPublicLineRecipeOwnerReceipt = Readonly<{
  sourceDrawableId:ElementId; sourceStatementId:string; sourceStatementIndex:number;
  providerInstanceId:ElementId; providerInstanceStatementId:string; providerInstanceStatementIndex:number;
  providerPath:readonly string[]; definitionStatementId:string; definitionDocumentId?:DocumentId;
  exportName:string; exportBlockStatementId:string; exportEntryIndex:number;
  providerRecipe?:DirectPublicLineRecipeIdentity; callerRecipe?:DirectPublicLineRecipeIdentity;
}>;
export type DirectPublicLineSourceStageReceipt = Readonly<{
  consumerRuntimeElementId:ElementId; consumerStatementId:string; consumerStatementIndex:number;
  rootDocumentId?:DocumentId; sourceRevision:number; parameterKey:"source"; sourceText:string;
  sourceSpan:Readonly<DslSpan>; physicalSpan:Readonly<{from:number;to:number}>;
  owner:DirectPublicLineRecipeOwnerReceipt;
  stagePath:readonly string[]; selectedRecipeId?:string;
}>;

export type ModuleGeometryRuntimeCompilation = {
  diagnostics: readonly DslDiagnostic[];
  resolversByRuntimeElementId: ReadonlyMap<ElementId, DslGeometryResolverOverrides>;
  geometryInputTargetsByRuntimeElementId: ReadonlyMap<ElementId, ReadonlyMap<string, GeometryInputTarget | readonly GeometryInputTarget[]>>;
  geometryInputTargetSourcesByRuntimeElementId: ReadonlyMap<ElementId, ReadonlyMap<string, RuntimeGeometryInputTarget | readonly RuntimeGeometryInputTarget[]>>;
  /** Complete selected authored geometry read stages after the canonical
   * runtime recipe order is available, before scalar/graph lowering. */
  finalizeDirectModuleLineReadStages?: (recipes:readonly TransformationRecipe[])=>readonly DslDiagnostic[];
  directPublicLineSourceStageReceipts?: ReadonlyMap<ElementId,DirectPublicLineSourceStageReceipt>;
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
  const directLineReadSites:Array<{entry:MaterializedExecutionStatement;site:ModuleGeometryReferenceSite}>=[];
  const directPublicLineSourceStageReceipts=new Map<ElementId,DirectPublicLineSourceStageReceipt>();
  for (const entry of moduleMaterialization.executionStatements) {
    if (entry.type === "moduleInstance") continue;
    const sites = entrySites(entry);
    if(entry.type==="materializedLine"&&entry.statement.kind==="element"&&entry.statement.construction==="from"){
      const authored=sites.filter(site=>site.parameterKey==="source"&&!site.runtimeOnly);
      if(authored.length===1)directLineReadSites.push({entry,site:authored[0]!});
    }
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

  /** Finalize the exact direct line read receipts together. Recipes are not
   * available during initial geometry binding; doing this before returning
   * the compiler result lets every subsequent typed consumer see one stage. */
  const finalizeDirectModuleLineReadStages=(recipes:readonly TransformationRecipe[]):readonly DslDiagnostic[]=>{
    const issues:DslDiagnostic[]=[];
    if(!directLineReadSites.length||!recipes.length){directLineReadSites.length=0;return issues;}
    const byOwner=transformationRecipesByOwner(recipes);
    const samePath=(a:readonly string[]|undefined,b:readonly string[])=>!!a&&a.length===b.length&&a.every((part,i)=>part===b[i]);
    const sameSpan=(a:{start:number;end:number}|undefined|null,b:{start:number;end:number}|undefined|null)=>
      !!a&&!!b&&a.start===b.start&&a.end===b.end;
    // This is an admission restriction on already parsed authored tuples.
    // Reuse the canonical numeric literal grammar; expressions or metadata
    // that happen to evaluate to the same coordinate are not literals.
    const literalTuple=(raw:string|undefined):readonly [number,number]|null=>{
      const text=raw?.trim();
      if(!text?.startsWith("(")||!text.endsWith(")"))return null;
      const parts=text.slice(1,-1).split(",").map(part=>authoredNumericLiteralParts(part.trim()));
      if(parts.length!==2||!parts[0]||!parts[1]||parts[0].metadata||parts[1].metadata)return null;
      const x=Number(parts[0].raw),y=Number(parts[1].raw);
      return Number.isFinite(x)&&Number.isFinite(y)?[x,y]:null;
    };
    const ownerReceipts=new Map<ElementId,DirectPublicLineRecipeOwnerReceipt|null>();
    const seenReceiptSites=new Set<ElementId>(),ambiguousReceipts=new Set<ElementId>();
    const sourceOf=(provider:InstanceContext)=>{
      const document=moduleRuntimeContext?.documentFor(provider.definitionDocumentId);
      if(moduleRuntimeContext&&!document)return null;
      return {statements:document?.statements??statements,ids:document?.statementIdByStatementIndex??stableStatementIdByIndex};
    };
    const ordinaryProvider=(provider:InstanceContext)=>{
      const instance=provider.instance,authored=statements[instance.statementIndex],source=sourceOf(provider),def=source?.statements[provider.definition.statementIndex];
      const id=materializedRuntimeElementId("moduleInstance",provider.path),origin=moduleMaterialization.originByRuntimeElementId.get(id);
      const identity=moduleMaterialization.runtimeIdentityByElementId.get(id);
      return provider.path.length===1&&instance.callerModuleDefinitionStatementId===null&&instance.calleeResolution==="resolved"&&
        authored?.kind==="moduleInstance"&&authored.enclosing===null&&!authored.calculationOnly&&authored.name===instance.name&&
        stableStatementIdByIndex.get(instance.statementIndex)===instance.statementId&&
        def?.kind==="moduleDefinition"&&def.enclosing===null&&def.name===provider.definition.name&&
        source?.ids.get(provider.definition.statementIndex)===provider.definitionStatementId&&
        !moduleMaterialization.calculationOnlyInstanceIds?.has(id)&&
        origin?.kind==="moduleInstance"&&origin.sourceStatementId===instance.statementId&&origin.sourceStatementIndex===instance.statementIndex&&
        origin.moduleDefinitionStatementId===provider.definitionStatementId&&origin.callerModuleDefinitionStatementId===null&&
        samePath(origin.instancePath,[instance.statementId])&&samePath(origin.runtimeInstancePath??origin.instancePath,provider.path)&&
        identity?.kind==="moduleInstance"&&samePath(identity.path,provider.path)&&identity.key===materializedRuntimeIdentityKey("moduleInstance",provider.path)&&
        (!moduleRuntimeContext||(origin.sourceDocumentId===moduleRuntimeContext.rootDocumentId&&origin.sourceIdentity?.documentId===moduleRuntimeContext.rootDocumentId&&
          origin.sourceIdentity?.localIdentity===instance.statementId&&origin.moduleDefinitionDocumentId===provider.definitionDocumentId&&
          origin.moduleDefinitionIdentity?.documentId===provider.definitionDocumentId&&origin.moduleDefinitionIdentity?.localIdentity===provider.definitionStatementId));
    };
    const exactBody=(provider:InstanceContext,sourceId:string,index:number,runtimeId:ElementId)=>{
      const source=sourceOf(provider),origin=moduleMaterialization.originByRuntimeElementId.get(runtimeId),identity=moduleMaterialization.runtimeIdentityByElementId.get(runtimeId);
      const path=provider.path,bodyPath=[...path,sourceId];
      if(!source||source.ids.get(index)!==sourceId||origin?.kind!=="moduleBody"||
        origin.sourceStatementId!==sourceId||origin.sourceStatementIndex!==index||origin.moduleDefinitionStatementId!==provider.definitionStatementId||
        origin.callerModuleDefinitionStatementId!==null||!samePath(origin.instancePath,[provider.instanceStatementId])||
        !samePath(origin.runtimeInstancePath??origin.instancePath,path)||
        runtimeId!==materializedRuntimeElementId("moduleBody",bodyPath)||
        identity?.kind!=="moduleBody"||!samePath(identity.path,bodyPath)||identity.key!==materializedRuntimeIdentityKey("moduleBody",bodyPath))return null;
      if(moduleRuntimeContext&&(origin.sourceDocumentId!==provider.definitionDocumentId||origin.sourceIdentity?.documentId!==provider.definitionDocumentId||
        origin.sourceIdentity?.localIdentity!==sourceId||origin.moduleDefinitionDocumentId!==provider.definitionDocumentId||
        origin.moduleDefinitionIdentity?.documentId!==provider.definitionDocumentId||
        origin.moduleDefinitionIdentity?.localIdentity!==provider.definitionStatementId))return null;
      const statement=source.statements[index];
      return statement?.enclosing?.statementIndex===provider.definition.statementIndex&&statement.enclosing.branch==="then"?statement:null;
    };
    const directOwnedLine=(provider:InstanceContext,exported:ExportEntry["exported"],elementId:ElementId)=>{
      const slot=exported.sourceSlot,source=sourceOf(provider);
      if(!source||exported.category!=="line"||exported.interfaceType!=="line"||exported.backingTarget||
        exported.ownerModuleDefinitionStatementId!==provider.definitionStatementId||!slot?.shorthand||
        slot.optionalMarkerSpan||slot.directConstSpan||slot.referenceOperand||slot.geometryOperand||slot.conditionalPoint||slot.directParameter||
        slot.name!==exported.name||slot.targetStatementId!==exported.exportedStatementId||slot.targetStatementIndex!==exported.exportedStatementIndex||
        slot.declarationStatementIds.length!==1||slot.declarationStatementIds[0]!==exported.exportedStatementId)return null;
      const body=exactBody(provider,exported.exportedStatementId,exported.exportedStatementIndex,elementId);
      const block=source.statements[slot.blockStatementIndex];
      if(body?.kind!=="element"||body.type!=="line"||body.category!=="line"||body.construction!=="segment"||body.name!==exported.name||
        body.exported||body.extractPart||block?.kind!=="moduleExportBlock"||block.enclosing?.statementIndex!==provider.definition.statementIndex||
        block.enclosing.branch!=="then"||source.ids.get(slot.blockStatementIndex)!==slot.blockStatementId)return null;
      const authored=block.entries[slot.entryIndex];
      return authored?.shorthand&&authored.name===exported.name&&sameSpan(authored.targetSpan,slot.targetSpan)&&sameSpan(authored.nameSpan,slot.nameSpan)
        ?body:null;
    };
    const receiptOwnerFor=(provider:InstanceContext,exported:ExportEntry["exported"],ownerId:ElementId,
        owner:DslStatement,ownerRecipes:readonly TransformationRecipe[]):DirectPublicLineRecipeOwnerReceipt|null=>{
      if(ownerReceipts.has(ownerId))return ownerReceipts.get(ownerId)??null;
      const build=():DirectPublicLineRecipeOwnerReceipt|null=>{
        // Initially admit only a literal authored segment and at most one
        // ordinary literal move in each frame. No receipt for no recipes.
        if(owner.kind!=="element"||owner.attrs.length!==2||!literalTuple(owner.attrs.find(attr=>attr.key==="start")?.value)||
          !literalTuple(owner.attrs.find(attr=>attr.key==="end")?.value)||!ownerRecipes.length||ownerRecipes.length>2||!exported.sourceSlot)return null;
        const source=sourceOf(provider)!;
        let providerRecipe:DirectPublicLineRecipeIdentity|undefined,callerRecipe:DirectPublicLineRecipeIdentity|undefined;
        for(const recipe of ownerRecipes){
          const root=recipe.runtimeInstancePath===undefined;
          const authored=(root?statements:source.statements)[recipe.sourceStatementIndex];
          if(authored?.kind!=="transformation"||authored.stageName!==null||authored.attrs.length!==2||
            recipe.operation.kind!=="move")return null;
          const from=literalTuple(authored.attrs.find(attr=>attr.key==="from")?.value),
            to=literalTuple(authored.attrs.find(attr=>attr.key==="to")?.value);
          const start=recipe.operation.startPoint,end=recipe.operation.endPoint;
          if(!from||!to||start?.mode!=="coordinate"||end?.mode!=="coordinate"||
            from[0]!==start.x||from[1]!==start.y||to[0]!==end.x||to[1]!==end.y)return null;
          const documentId=root?moduleRuntimeContext?.rootDocumentId:provider.definitionDocumentId;
          if(!recipe.sourceStatementId)return null;
          const evidence=Object.freeze({recipeId:recipe.id,sourceStatementId:recipe.sourceStatementId,
            sourceStatementIndex:recipe.sourceStatementIndex,...(documentId?{documentId}:{}),
            ...(recipe.runtimeInstancePath?{runtimeInstancePath:Object.freeze([...recipe.runtimeInstancePath])}:{})});
          if(root){if(callerRecipe)return null;callerRecipe=evidence;}
          else {if(providerRecipe)return null;providerRecipe=evidence;}
        }
        return Object.freeze({sourceDrawableId:ownerId,sourceStatementId:exported.exportedStatementId,
          sourceStatementIndex:exported.exportedStatementIndex,providerInstanceId:materializedRuntimeElementId("moduleInstance",provider.path),
          providerInstanceStatementId:provider.instance.statementId,providerInstanceStatementIndex:provider.instance.statementIndex,
          providerPath:Object.freeze([...provider.path]),definitionStatementId:provider.definitionStatementId,
          ...(provider.definitionDocumentId?{definitionDocumentId:provider.definitionDocumentId}:{}),
          exportName:exported.name,exportBlockStatementId:exported.sourceSlot.blockStatementId,exportEntryIndex:exported.sourceSlot.entryIndex,
          ...(providerRecipe?{providerRecipe}:{}),...(callerRecipe?{callerRecipe}:{})});
      };
      const receipt=build();ownerReceipts.set(ownerId,receipt);return receipt;
    };
    const refuse=(entry:MaterializedExecutionStatement,site:ModuleGeometryReferenceSite):void=>{
      const physical=entry.statement.kind==="element"?entry.statement.payloadPhysicalSpans?.source:undefined;
      const range=physical?.segments.length===1?physical.segments[0]:undefined;
      const source=entry.origin?.source;
      const rootIndex=rootDiagnosticIndex(entry.origin?.sourceDocumentId??moduleRuntimeContext?.rootDocumentId,entry.statement,entry.sourceStatementIndex);
      issues.push({severity:"error",line:entry.statement.line,column:site.span.start+1,
        code:"unresolved-transformation-stage",message:`stage「${site.reference.source}」はこの位置では利用できません。`,
        presentation:{key:"diagnostic.unresolved-transformation-stage",parameters:{stage:site.reference.source,target:site.reference.source}},
        ...(rootIndex!==undefined?{statementIndex:rootIndex,logicalSpan:site.span}:source&&range?{location:{source,range},exactSpanOnly:true}: {})});
    };
    for(const {entry,site} of directLineReadSites){
      if(seenReceiptSites.has(entry.runtimeElementId)){
        directPublicLineSourceStageReceipts.delete(entry.runtimeElementId);ambiguousReceipts.add(entry.runtimeElementId);
      }else seenReceiptSites.add(entry.runtimeElementId);
      const statement=entry.statement,ref=site.reference,target=ref.target;
      if(statement.kind!=="element"||statement.category!=="line"||!statement.name||statement.exported||statement.extractPart||
        ref.expectedGeometryKind!=="line"||ref.role!=="lineReference"||ref.coordinate!==null||!target)continue;
      const attr=statement.attrs.filter(item=>item.key==="source"),sourceSpan=statement.payloadSpans.source;
      if(attr.length!==1||attr[0]!.value!==ref.source||!sameSpan(site.span,sourceSpan)||!sameSpan(ref.span,sourceSpan)||
        !sameSpan(sourceSpan,{start:attr[0]!.valueStart,end:attr[0]!.valueEnd}))continue;
      const usePath=entry.runtimeInstancePath??entry.instancePath;
      let provider:InstanceContext,exported:ExportEntry["exported"],ownerId:ElementId;
      if(!entry.origin&&usePath.length===0&&statement.enclosing===null&&
        statements[entry.sourceStatementIndex]===statement&&stableStatementIdByIndex.get(entry.sourceStatementIndex)===entry.sourceStatementId&&
        target.kind==="deferredModuleExport"&&ref.resolution==="deferred"&&target.expectedInterfaceType==="line"&&target.expectedGeometryKind==="line"&&
        target.pointKey===undefined&&!target.stagePath?.length&&ref.source===target.instanceName+"."+target.exportName){
        const instance=moduleRuntimeContext?moduleRuntimeContext.instanceFor(target.instanceIdentity):moduleSemanticAnalysis.instancesByStatementId.get(target.instanceStatementId);
        if(!instance||instance.statementId!==target.instanceStatementId||instance.statementIndex!==target.instanceStatementIndex||instance.name!==target.instanceName||
          instance.statementIndex>=entry.sourceStatementIndex)continue;
        if(moduleRuntimeContext&&(target.instanceIdentity?.documentId!==moduleRuntimeContext.rootDocumentId||
          target.instanceIdentity.localIdentity!==instance.statementId||moduleSemanticAnalysis.instancesByStatementId.get(instance.statementId)!==instance))continue;
        const path=moduleRuntimeContext?moduleRuntimeContext.runtimePathForInstance([],instance):[instance.statementId];
        const context=contextsByPath.get(pathKey(path));
        if(!context||context.instance!==instance||!ordinaryProvider(context))continue;
        const bound=boundModuleGeometryExport(target,[],contextsByPath,exportsByPath,path);
        if(!bound||bound.alias.kind!=="line"||bound.alias.interfaceType!=="line"||bound.alias.stagePath?.length||!samePath(bound.instancePath,path))continue;
        if(moduleRuntimeContext&&(target.exportedIdentity?.documentId!==context.definitionDocumentId||
          target.exportedIdentity?.localIdentity!==bound.exported.exportedStatementId))continue;
        provider=context;exported=bound.exported;ownerId=bound.alias.elementId;
      }else if(entry.origin?.kind==="moduleBody"&&usePath.length===1&&target.kind==="sourceGeometry"&&ref.resolution==="resolved"&&
        target.geometryKind==="line"&&target.category==="line"&&target.pointKey===undefined){
        const context=contextsByPath.get(pathKey(usePath));
        if(!context||!ordinaryProvider(context)||exactBody(context,entry.sourceStatementId,entry.sourceStatementIndex,entry.runtimeElementId)!==statement||
          target.statementIndex>=entry.sourceStatementIndex)continue;
        const source=sourceOf(context),body=source?.statements[target.statementIndex];
        if(!body?.name||body.name!==ref.source||source?.ids.get(target.statementIndex)!==target.statementId)continue;
        if(moduleRuntimeContext&&(target.identity?.documentId!==context.definitionDocumentId||target.identity?.localIdentity!==target.statementId))continue;
        const bound=exportsByPath.get(pathKey(usePath))?.get(body.name);
        if(!bound||bound.alias.kind!=="line"||bound.alias.interfaceType!=="line"||bound.alias.stagePath?.length||
          bound.exported.exportedStatementId!==target.statementId||bound.exported.exportedStatementIndex!==target.statementIndex)continue;
        provider=context;exported=bound.exported;ownerId=bound.alias.elementId;
      }else continue;
      const owner=directOwnedLine(provider,exported,ownerId);
      if(!owner)continue;
      const ownerRecipes=byOwner.get(ownerId)??[];
      const hasCaller=ownerRecipes.some(recipe=>recipe.runtimeInstancePath===undefined);
      if(!ownerRecipes.length||ownerRecipes.some(recipe=>!ordinaryDirectLineTranslationRecipe(recipe,ownerId)||
          (recipe.runtimeInstancePath!==undefined&&!samePath(recipe.runtimeInstancePath,provider.path))))continue;
      // Check the recipe's own authored document and scope independently of
      // its runtime ID. Never compare a provider-local index with the caller.
      const source=sourceOf(provider)!;
      if(ownerRecipes.some(recipe=>{
        const root=recipe.runtimeInstancePath===undefined,authored=(root?statements:source.statements)[recipe.sourceStatementIndex];
        const expected=root?provider.instance.name+"."+owner.name:owner.name;
        return recipe.sourceStatementIndex<=(root?provider.instance.statementIndex:exported.exportedStatementIndex)||
          authored?.kind!=="transformation"||authored.construction!=="move"||authored.targets.length!==1||authored.targets[0]?.source!==expected||
          recipe.targets[0]?.source!==expected||(root?authored.enclosing!==null:authored.enclosing?.statementIndex!==provider.definition.statementIndex||authored.enclosing.branch!=="then");
      }))continue;
      if(ownerRecipes.some(recipe=>(recipe.runtimeInstancePath===undefined?stableStatementIdByIndex:source.ids).get(recipe.sourceStatementIndex)!==recipe.sourceStatementId)){
        if(hasCaller)refuse(entry,site);continue;
      }
      // Provider-only root reads already use the completed child publication.
      // Observing that receipt must not change inputs or issue diagnostics.
      if(!hasCaller&&usePath.length!==0)continue;
      const stage=hasCaller?directModuleLineUseStage({ownerId,ownerRecipes,providerPath:provider.path,usePath,useStatementIndex:entry.sourceStatementIndex}):["final"];
      if(!stage){if(hasCaller)refuse(entry,site);continue;}
      const inputs=geometryInputTargetsByRuntimeElementId.get(entry.runtimeElementId),sources=geometryInputTargetSourcesByRuntimeElementId.get(entry.runtimeElementId);
      const input=inputs?.get("source"),sourceTarget=sources?.get("source");
      if(!input||!sourceTarget||!("kind" in input)||!("kind" in sourceTarget)||input.kind!=="drawable"||sourceTarget.kind!=="drawable"||
        input.elementId!==ownerId||sourceTarget.elementId!==ownerId||input.geometryType!=="line"||sourceTarget.geometryType!=="line"||
        input.pointKey!==undefined||sourceTarget.pointKey!==undefined||input.sourceText!==sourceTarget.sourceText||
        !samePath(input.stagePath??["final"],sourceTarget.stagePath??["final"])){
        if(hasCaller)refuse(entry,site);continue;
      }
      if(hasCaller&&!samePath(input.stagePath,stage)){
        const selected={...sourceTarget,stagePath:stage};
        // The scalar lowering consumes the authored source map first. Both
        // maps must carry the identical selected receipt.
        sources!.set("source",selected);inputs!.set("source",selected);
      }
      if(usePath.length!==0||(!hasCaller&&!samePath(input.stagePath??["final"],stage)))continue;
      const ownerReceipt=receiptOwnerFor(provider,exported,ownerId,owner,ownerRecipes);
      const physical=statement.payloadPhysicalSpans?.source;
      const segment=physical?.segments.length===1?physical.segments[0]:undefined;
      if(!ownerReceipt||!sourceSpan||!segment||physical?.sourceRevision!==statement.sourceRevision||
        segment.to-segment.from!==ref.source.length||ambiguousReceipts.has(entry.runtimeElementId))continue;
      const checkpoint=stage[0];
      const selectedRecipes=checkpoint==="base"?[]:checkpoint==="final"&&!hasCaller?
        ownerRecipes.filter(recipe=>recipe.runtimeInstancePath!==undefined):
        ownerRecipes.filter(recipe=>(collisionSafeRootRecipeStage(recipe,ownerId,ownerRecipes)??recipe.stageName)===checkpoint);
      if(stage.length!==1||(checkpoint!=="base"&&selectedRecipes.length!==1))continue;
      const selectedRecipeId=selectedRecipes[0]?.id;
      directPublicLineSourceStageReceipts.set(entry.runtimeElementId,Object.freeze({
        consumerRuntimeElementId:entry.runtimeElementId,consumerStatementId:entry.sourceStatementId,
        consumerStatementIndex:entry.sourceStatementIndex,...(moduleRuntimeContext?{rootDocumentId:moduleRuntimeContext.rootDocumentId}:{}),
        sourceRevision:statement.sourceRevision,parameterKey:"source",sourceText:ref.source,sourceSpan:Object.freeze({...sourceSpan}),
        physicalSpan:Object.freeze({...segment}),owner:ownerReceipt,stagePath:Object.freeze([...stage]),
        ...(selectedRecipeId?{selectedRecipeId}:{})}));

    }
    directLineReadSites.length=0;
    return issues;
  };

  return {
    diagnostics,
    resolversByRuntimeElementId,
    geometryInputTargetsByRuntimeElementId,
    geometryInputTargetSourcesByRuntimeElementId,
    finalizeDirectModuleLineReadStages,
    ...(directLineReadSites.length?{directPublicLineSourceStageReceipts}:{}),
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
