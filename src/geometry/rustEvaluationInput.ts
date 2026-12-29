import type { GeneratedOccurrenceInputSelector } from "./generatedOccurrenceInputInspection";
import { queryEndpointsForEvaluation } from "./calculationOnlyQuery";
import { parseGeneratedLegacyRangeSelector, type GeneratedLegacyRangeSelector } from "./generatedLegacyRangeInspection";
import { moduleLoopMaterializationCensus, type ModuleLoopMaterializationCensus } from "./moduleLoopMaterializationCensus";
import type { LocalLoopInspectionSelector } from "../scalars/localLoopInspectionCapture";
import { parseLocalLoopInspectionSelector, parseModuleLoopInspectionBatchSelector, type ModuleLoopInspectionBatchSelector } from "../scalars/localLoopInspectionPayload";
import { isScalarInspectionSelector } from "../scalars/scalarInspection";
import type { ScalarInspectionSelector } from "@nuinuicad/nui-language";
import type { CadElement, DrawingModifierDefinition, ElementId } from "../types/geometry";
import { isRustLinearMutationEligible } from "../scalars/linearMutationEvaluator";
import { moduleDemandWireFor,moduleGeneratedIndexSelector, type ModuleDemandWire, type TypedScalarExpression, type TypedDependencyGraph } from "@nuinuicad/nui-language";
import { buildRustBindingMutationPayload, type RustBindingMutationPayload } from "./bindingVersionPayload";
import type { EvaluateElementsOptions } from "./evaluate";
import type { PropertyBindingRuntimeEntry } from "./propertyBindingRuntime";
import type { NumericBindingRuntimeEntry } from "./numericBindingRuntime";
import type { TransformationNumericBindingRuntimeEntry } from "./numericBindingRuntime";
import { toRustTextTemplateSegments, type RustTextTemplateSegment } from "./textTemplateRuntime";
import type { ModuleMaterialization, OptionalGeometryIterationSource } from "@nuinuicad/nui-language";
import type { GeometryInputCollectionNode } from "../types/geometry";
import type { GeometryInputTarget } from "../types/geometry";

type ConditionExpressionInput = { elementId: ElementId; expression: TypedScalarExpression };
type TextTemplateInput = { elementId: ElementId; segments: readonly RustTextTemplateSegment[] };

type SelectedGraphLineProof = {
  bindingId: string;
  sourceOrder: number;
  elementId: string;
  instanceIds: readonly string[];
  backing: "root" | "module";
  selection: { kind: "property" } | { kind: "builtinArgument"; slot: number } |
    { kind: "generatedProperty"; loopId: string } |
    { kind: "carryProperty"; carryBindingId: string; ownerStatementId: string; nextElementId: string; generatedNextTemplateId?: string };
};

const rustGeometryInputTarget = (target: GeometryInputTarget): GeometryInputTarget => {
  const withoutSourceText = { ...target } as GeometryInputTarget & { sourceText?: string };
  delete withoutSourceText.sourceText;
  if (withoutSourceText.kind === "geometryValueMap") {
    return {
      ...withoutSourceText,
      source: withoutSourceText.source.kind === "rangeNumber" ? withoutSourceText.source : rustGeometryInputTarget(withoutSourceText.source)
    } as GeometryInputTarget;
  }
  return withoutSourceText as GeometryInputTarget;
};

const isGeometryInputTargetList = (
  target: GeometryInputTarget | readonly GeometryInputTarget[]
): target is readonly GeometryInputTarget[] => Array.isArray(target);

export type EvaluateDocumentInput = {
  inspectionSelector?: ScalarInspectionSelector | { mode: "localRange"; selector: LocalLoopInspectionSelector } |
    {mode: "moduleLoopBatch"; selector: ModuleLoopInspectionBatchSelector} |
    {mode: "generatedLegacyRange"; selector: GeneratedLegacyRangeSelector} |
    {mode: "generatedOccurrenceInputs"; selector: GeneratedOccurrenceInputSelector} |
    {mode: "localRangeGeneratedInput"; selector: import("./generatedOccurrenceInputInspection").LocalRangeGeneratedInputSelector};
  elements: CadElement[];
  evaluationOrder?: readonly ElementId[];
  transformationRecipes?: readonly import("@nuinuicad/nui-language").TransformationRecipe[] | {
    recipes: readonly import("@nuinuicad/nui-language").TransformationRecipe[];
    dependencyPlans: readonly import("@nuinuicad/nui-language").TypedTransformationDependencyPlan[];
    numericBindings: readonly TransformationNumericBindingRuntimeEntry[];
  };
  transformationDependencyPlans?: readonly import("@nuinuicad/nui-language").TypedTransformationDependencyPlan[];
  sourceStatementIndices?: Array<{ elementId: ElementId; statementIndex: number }>;
  evaluationLimitIndex?: number;
  drawingModifiers?: readonly DrawingModifierDefinition[];
  scalarProgram?: EvaluateElementsOptions["scalarProgram"];
  scalarExpressionPayload?: {
    numericBindings: readonly NumericBindingRuntimeEntry[];
    geometryCarryPropertyReads?: TypedDependencyGraph["geometryCarryPropertyReads"];
    conditionalDependencyGraph?: Pick<TypedDependencyGraph, "edges" | "conditionalFramePreparations"> & { orderedGeneratedOccurrenceReads?:readonly import("@nuinuicad/nui-language").OrderedGeneratedOccurrenceRead[]; retainedLogicalActivations?:readonly {edgeIdentity:string;alternatives:readonly import("@nuinuicad/nui-language").TypedDependencyActivation[]}[]; moduleDemand?: ModuleDemandWire & { ordinaryBindingIds: readonly string[]; queryEndpointIds?: readonly string[] } };
  };
  bindingVersions?: RustBindingMutationPayload;
  propertyBindings?: readonly PropertyBindingRuntimeEntry[];
  numericBindings?: readonly NumericBindingRuntimeEntry[];
  geometryValueProgram?: EvaluateElementsOptions["geometryValueProgram"];
  geometryInputTargets?: Array<{
    elementId: ElementId;
    parameters: Array<{
      parameterKey: string;
      target: import("../types/geometry").GeometryInputTarget | readonly import("../types/geometry").GeometryInputTarget[];
    }>;
  }>;
  geometryCollectionNodes?: Array<
    { collectionValueId: string; value: GeometryInputCollectionNode } |
    { collectionValueId: string; optionalIterationSource: OptionalGeometryIterationSource }
  >;
  conditionExpressions?: readonly ConditionExpressionInput[];
  textTemplates?: readonly TextTemplateInput[];
  textPropertyBindings?: readonly PropertyBindingRuntimeEntry[];
  moduleMaterialization?: {
    instances: readonly ModuleMaterialization["instanceBaseGeometrySnapshots"][number][];
    /** Complete executable binding ownership, independent of sparse Module demand. */
    generatedReadBindingOwnership?: {
      bindingOwners: readonly {bindingId:string;instanceId:ElementId}[];
      rootBindingIds: readonly string[];
    };
    extractFailureIsolation?: EvaluateElementsOptions["extractFailureIsolation"];
    loopInspectionCensus?: ModuleLoopMaterializationCensus;
    selectedGraphLineProof?: SelectedGraphLineProof;
    parameterOccurrenceRequests?: EvaluateElementsOptions["moduleParameterOccurrenceRequests"];
  };
};

/** The sole JSON-shaped projection sent to Rust, shared by host transports and parity. */
export const buildRustEvaluationInput = (
  elements: CadElement[],
  options: EvaluateElementsOptions = {},
  {
    includeBindingVersions = true
  }: { includeBindingVersions?: boolean } = {}
): EvaluateDocumentInput => {
  const requested=options.calculationOnlyModuleIds;
  const moduleDemand=requested?.size&&options.typedDependencyGraph
    ? moduleDemandWireFor(options.typedDependencyGraph,options.moduleMaterialization?.instanceBaseGeometrySnapshots??[],requested)
    : undefined;
  if(requested?.size&&!moduleDemand)throw Error("Unproved calculation-only Module scope");
  const queryEndpointIds = queryEndpointsForEvaluation(options);
  if(queryEndpointIds.length&&!moduleDemand)throw Error("Calculation-only query without scope");
  const mutationPayload = includeBindingVersions && options.bindingVersions && isRustLinearMutationEligible(options.bindingVersions)
    ? buildRustBindingMutationPayload(
        options.bindingVersions,
        elements,
        options.statementInfoByElementId,
        options.statementIdByStatementIndex,
        options.sourceExecutionPositionByElementId,
        options.scalarExecutionPositionByElementId,
        options.moduleConditionalOwnerStatementIdByElementId,
        options.moduleForGroupExecutionOwnerByElementId,
        options.scalarProgram?.collectionValues
      )
    : undefined;
  // Explicitly classify every runtime slot. Native validates this complete
  // partition against the decoded program; a missing sparse owner is not
  // silently reinterpreted as an ordinary declaration.
  const moduleReadOwnership=!!options.moduleMaterialization?.instanceBaseGeometrySnapshots.length&&!!options.typedDependencyGraph&&
    elements.some(element=>element.type==="forGroup");
  const executionBindingIds=moduleDemand||moduleReadOwnership?new Set<string>(mutationPayload
    ? [...mutationPayload.versions.map(row=>String(row.bindingId)),
      ...mutationPayload.forGroupOwners.map(owner=>owner.iterationBindingId),
      ...(mutationPayload.immutableForGroups??[]).flatMap(plan=>[
        ...plan.carries.flatMap(carry=>[carry.bindingId,carry.nextBindingId??carry.bindingId]),
        ...(plan.geometryCarries??[]).map(carry=>carry.bindingId),
        ...(plan.collectionCarries??[]).map(carry=>carry.bindingId),
        ...(plan.geometryCollectionCarries??[]).map(carry=>carry.bindingId)])]
    : (options.scalarProgram?.statements??[]).flatMap(row=>[row.bindingId,...(row.iterationOwnerBindingId?[row.iterationOwnerBindingId]:[])])):undefined;
  // Synthetic value-map binders are compiler-owned lexical locals, not
  // independently executable version slots. Partition only the decoded
  // executable census (native independently checks completeness).
  const executableBindingOwners=moduleDemand?.bindingOwners.filter(owner=>executionBindingIds?.has(owner.bindingId));
  const sparseBindingIds=new Set(executableBindingOwners?.map(owner=>owner.bindingId));
  const moduleDemandWithCensus=moduleDemand&&executionBindingIds?{...moduleDemand,bindingOwners:executableBindingOwners??[],
    ordinaryBindingIds:[...executionBindingIds].filter(id=>!sparseBindingIds.has(id)),
    ...(queryEndpointIds.length ? {queryEndpointIds} : {})}:undefined;
  const generatedReadBindingOwnership=moduleReadOwnership&&executionBindingIds?{
    bindingOwners:[...(options.typedDependencyGraph?.moduleBindingOwnerById??[])].filter(([id])=>executionBindingIds.has(id))
      .map(([bindingId,instanceId])=>({bindingId,instanceId})),
    rootBindingIds:[...executionBindingIds].filter(id=>!options.typedDependencyGraph?.moduleBindingOwnerById?.has(id))
  }:undefined;
  const generated = options.generatedLegacyRangeSelector &&
    parseGeneratedLegacyRangeSelector(options.generatedLegacyRangeSelector);
  const admittedGenerated = generated && !options.inspectionSelector && !options.localLoopInspectionSelector &&
    !options.moduleLoopInspectionBatchSelector && options.evaluationLimitIndex === undefined &&
    !options.moduleMaterialization && generated.executionMode === (options.bindingVersions?.requiresExecutionOrdering ? "ordered" : "generic") &&
    options.statementInfoByElementId?.get(generated.ownerElementId)?.statementIndex === generated.ownerStatementIndex &&
    options.statementInfoByElementId?.get(generated.templateElementId)?.statementIndex === generated.templateStatementIndex
    ? generated : undefined;
  let selectedGenerated: GeneratedLegacyRangeSelector | undefined;
  if (admittedGenerated?.executionMode === "ordered" && mutationPayload) {
    const generatedOrderedOwner = mutationPayload.forGroupOwners.find(owner =>
      owner.elementId === admittedGenerated.ownerElementId && owner.ownerStatementId === admittedGenerated.ownerStatementId &&
      owner.scopeId === admittedGenerated.scopeId && owner.iterationBindingId === admittedGenerated.iterationBindingId &&
      !owner.moduleExecutionOwner);
    if (generatedOrderedOwner) {
      const carry = mutationPayload.immutableForGroups?.find(group => group.ownerStatementId === admittedGenerated.ownerStatementId);
      if (!carry?.carries.length && !carry?.geometryCarries?.length && !carry?.collectionCarries?.length) {
        selectedGenerated = admittedGenerated;
      }
    }
  } else if (admittedGenerated?.executionMode === "generic" && !mutationPayload) {
    selectedGenerated = admittedGenerated;
  }
  const loop = parseLocalLoopInspectionSelector(options.localLoopInspectionSelector);
  const inspection = loop && options.evaluationLimitIndex === undefined &&
    !(loop.moduleInstanceId && loop.selected.kind === "binder") &&
    loop.requiresExecutionOrdering === Boolean(mutationPayload)
    ? { mode: "localRange" as const, selector: loop } : undefined;
  const batch = !options.localLoopInspectionSelector && !options.inspectionSelector &&
    options.evaluationLimitIndex === undefined && mutationPayload && options.moduleMaterialization
    ? parseModuleLoopInspectionBatchSelector(options.moduleLoopInspectionBatchSelector) : undefined;
  const loopInspectionCensus = batch && options.moduleMaterialization &&
    moduleLoopMaterializationCensus(options.moduleMaterialization, batch);
  const graph = options.graphLineInspection;
  const selected = options.inspectionSelector;
  const selectedGraphLineProof: SelectedGraphLineProof | undefined = graph &&
    selected?.ownerKind === undefined && selected?.graphLineCallerId === graph.callerInstanceId &&
    selected.bindingId === graph.bindingId && selected.sourceOrder === graph.sourceOrder &&
    selected.rootSpan.start === graph.node.span.start && selected.rootSpan.end === graph.node.span.end &&
    graph.acceptsExactFrame(options.moduleMaterialization, graph.node)
    ? { bindingId: graph.bindingId, sourceOrder: graph.sourceOrder, elementId: graph.elementId,
      instanceIds: graph.selectedModuleInstanceIds, backing: graph.backing,
      selection: graph.selection.kind === "property" ? { kind: "property" }
        : graph.selection.kind === "builtinArgument" ? { kind: "builtinArgument", slot: graph.selection.slot }
          : graph.selection.kind === "generatedProperty" ? { kind: "generatedProperty", loopId: graph.selection.loopId }
          : { kind: "carryProperty", carryBindingId: graph.selection.carryBindingId,
            ownerStatementId: graph.selection.ownerStatementId, nextElementId: graph.selection.nextElementId,
            ...(graph.selection.generatedNextTemplateId
              ? { generatedNextTemplateId: graph.selection.generatedNextTemplateId } : {}) } }
    : undefined;
  return {
    elements,
    ...(selectedGenerated ? { inspectionSelector: { mode: "generatedLegacyRange" as const, selector: selectedGenerated } } :
      inspection ? { inspectionSelector: inspection }
      : batch && loopInspectionCensus ? {inspectionSelector: {mode: "moduleLoopBatch" as const, selector: batch}}
      : isScalarInspectionSelector(options.inspectionSelector) ? { inspectionSelector: options.inspectionSelector } : {}),
    ...(options.evaluationOrder ? { evaluationOrder: options.evaluationOrder } : {}),
    ...(options.transformationRecipes?.length
      ? {
          transformationRecipes: {
            recipes: options.transformationRecipes,
            dependencyPlans: options.transformationDependencyPlans ?? [],
            numericBindings: options.transformationNumericBindingEntries ?? []
          }
        }
      : {}),
    ...(options.statementInfoByElementId?.size
      ? {
          sourceStatementIndices: Array.from(options.statementInfoByElementId, ([elementId, info]) => ({
            elementId,
            statementIndex: info.statementIndex
          }))
        }
      : {}),
    evaluationLimitIndex: options.evaluationLimitIndex,
    drawingModifiers: options.drawingModifiers ?? [],
    ...(mutationPayload
      ? { bindingVersions: mutationPayload }
      : options.scalarProgram ? { scalarProgram: options.scalarProgram } : {}),
    ...(options.propertyBindingEntries?.length ? { propertyBindings: options.propertyBindingEntries } : {}),
    ...((options.numericBindingEntries?.length || options.typedDependencyGraph)
      ? {
          scalarExpressionPayload: {
            numericBindings: options.numericBindingEntries ?? [],
            ...(options.typedDependencyGraph?.geometryCarryPropertyReads?.length ? { geometryCarryPropertyReads: options.typedDependencyGraph.geometryCarryPropertyReads } : {}),
            ...(options.typedDependencyGraph
              ? { conditionalDependencyGraph: { ...(options.typedDependencyGraph.loopMemberDemands?.length?{loopMemberDemands:options.typedDependencyGraph.loopMemberDemands}:{}),edges: moduleDemand
                  ? [...options.typedDependencyGraph.edges,...(options.typedDependencyGraph.temporalCarryDemandEdges??[])].map(edge=>({
                    ...edge,
                    ...(edge.moduleCompletion?{moduleCompletion:edge.moduleCompletion}:{}),
                    ...(edge.demandIndexAlternatives?{demandIndexAlternatives:edge.demandIndexAlternatives}:{}),
                    ...(edge.generatedSelectionStage?{generatedSelectionStage:true}:{}),
                    ...(edge.moduleConservativeSchedulingOwner?{moduleConservativeSchedulingOwner:edge.moduleConservativeSchedulingOwner}:{}),
                    ...(edge.generatedOccurrenceDemands?{generatedOccurrenceDemands:edge.generatedOccurrenceDemands.map(request=>({
                      ...request,selector:moduleGeneratedIndexSelector(edge,request)
                    }))}:{}),
                  }))
                  : options.typedDependencyGraph.edges, ...(mutationPayload&&options.typedDependencyGraph.conditionalFramePreparations?.length?{conditionalFramePreparations:options.typedDependencyGraph.conditionalFramePreparations}:{}), ...(options.typedDependencyGraph.orderedGeneratedOccurrenceReads?.size?{orderedGeneratedOccurrenceReads:[...options.typedDependencyGraph.orderedGeneratedOccurrenceReads.values()].flat()}:{}), ...(options.typedDependencyGraph.retainedLogicalActivationByEdge?.size?{retainedLogicalActivations:[...options.typedDependencyGraph.retainedLogicalActivationByEdge].map(([edgeIdentity,alternatives])=>({edgeIdentity,alternatives}))}:{}), ...(moduleDemandWithCensus?{moduleDemand:moduleDemandWithCensus}:{}) } }
              : {})
          }
        }
      : {}),
    ...(options.geometryValueProgram?.length ? { geometryValueProgram: options.geometryValueProgram } : {}),
    ...(options.geometryInputTargetsByElementId?.size
      ? {
          geometryInputTargets: Array.from(options.geometryInputTargetsByElementId, ([elementId, parameters]) => ({
          elementId,
            parameters: Array.from(parameters, ([parameterKey, target]) => ({
              parameterKey,
              target: isGeometryInputTargetList(target)
                ? target.map((item) => rustGeometryInputTarget(item))
                : rustGeometryInputTarget(target)
            }))
          }))
        }
      : {}),
    ...(options.geometryCollectionNodesByValueId?.size || options.optionalGeometryIterationSources?.size
      ? { geometryCollectionNodes: [
          ...Array.from(options.geometryCollectionNodesByValueId ?? [], ([collectionValueId, value]) => ({ collectionValueId, value })),
          ...Array.from(options.optionalGeometryIterationSources ?? [], ([collectionValueId, optionalIterationSource]) => ({
            collectionValueId, optionalIterationSource
          }))
        ] }
      : {}),
    ...(options.conditionalGroupConditionsByElementId?.size
      ? { conditionExpressions: Array.from(options.conditionalGroupConditionsByElementId, ([elementId, expression]) => ({ elementId, expression })) }
      : {}),
    ...(options.textTemplateEntriesByElementId?.size
      ? { textTemplates: Array.from(options.textTemplateEntriesByElementId, ([elementId, ast]) => ({ elementId, segments: toRustTextTemplateSegments(ast) })) }
      : {}),
    ...(options.textPropertyBindingEntries?.length ? { textPropertyBindings: options.textPropertyBindingEntries } : {}),
    ...(options.moduleMaterialization?.instanceBaseGeometrySnapshots.length || options.moduleParameterOccurrenceRequests?.length
      ? { moduleMaterialization: { instances: options.moduleMaterialization?.instanceBaseGeometrySnapshots ?? [],
          ...(generatedReadBindingOwnership ? { generatedReadBindingOwnership } : {}),
          ...(loopInspectionCensus ? { loopInspectionCensus } : {}),
          ...(selectedGraphLineProof ? { selectedGraphLineProof } : {}),
          ...(options.moduleParameterOccurrenceRequests?.length ? {
            parameterOccurrenceRequests: options.moduleParameterOccurrenceRequests.map(({ target, ...request }) => ({
              ...request, target: rustGeometryInputTarget(target) as typeof target
            }))
          } : {}),
          ...(options.extractFailureIsolation ? { extractFailureIsolation: options.extractFailureIsolation } : {}) } }
      : {})
  };
};
