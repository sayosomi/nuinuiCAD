import {generatedOrdinalRoster,generatedOrdinalScope,hasUniqueGeneratedOrdinal,pendingScopedOrdinal,PublishedGeneratedModuleOwners,RetainedScopedOrdinalEvents,ScopedGeneratedExpectedCounts,type ScopedOrdinalWait} from "./generatedOrdinalRows";
import { createGeneratedReadAvailability } from "./generatedReadAvailability";
import {geometryCollectionCarryReleaseOccurrenceKeys} from "@nuinuicad/nui-language";
import { scalarTypeOfDslValueType } from "@nuinuicad/nui-language";
import { ActualReads } from "../scalars/actualReads";
import { createModuleDemandExecution } from "./moduleDemandExecution";
import { isNumericArithmeticOperator, legacyBezierCoordinate } from "@nuinuicad/nui-language";
import {
  generatedLegacyRangeTerminalSelector, generatedLegacyRowForPayload, type GeneratedLegacyRangeInspection, type GeneratedLegacyRangeRow, type GeneratedLegacyRangeSelector
} from "./generatedLegacyRangeInspection";
import type { MaterializedLegacyArithmeticOperator } from "./numericSelectedLegacySplice";
import { parseLocalLoopInspectionSelector, parseModuleLoopInspectionBatchSelector, sameLocalLoopInspectionSelector } from "../scalars/localLoopInspectionPayload";
import { moduleLoopMaterializationCensus } from "./moduleLoopMaterializationCensus";
import { createModuleLoopInspectionBatchCapture } from "../scalars/localLoopInspectionBatch";
import type { ModuleLoopInspectionBatchSelector } from "../scalars/localLoopInspectionPayload";
import { optionalIterationMemberAt } from "./optionalIterationMembers";
import { readDslLocalLoopCondition } from "@nuinuicad/nui-language";
import { localLoopAncestorIds, localLoopMemberTypeMatches, localLoopMemberMatches, createNestedNumericLoopInspection, createLocalLoopExpressionProbe, createLocalLoopInspectionCapture, orderedRecordInspectionRootMatches, geometryInspectionRootMatches, type LocalLoopInspectionSelector, type LocalLoopInspectionResult } from "../scalars/localLoopInspectionCapture";
import { acceptsDrawableNumericInspectionKey, acceptsDrawablePropertyInspectionKey, drawablePropertyInspectionType, getParameterValue, legacyPolylineCoordinate } from "@nuinuicad/nui-language";
import type { DslEvaluationResultTarget, ScalarInspectionSelector, StatementInfo } from "@nuinuicad/nui-language";
import { createScalarInspectionCapture, isScalarInspectionSelector, parseScalarInspectionResult, type ScalarInspectionFrame } from "../scalars/scalarInspection";
import { extractPathInterval, type ExtractBoundary } from "./extractPathInterval";
import type {
  CadElement,
  ComputedGeometry,
  DependencyError,
  DrawingModifierDefinition,
  ElementId,
  EvaluationResult,
  EvaluationWarning,
  ForGroupGeneratedOccurrenceStep,
  ForGroupGeneratedRow,
  GeometryMutationExecution,
  GeometryInputTarget,
  PointAnchor
} from "../types/geometry";
import type { ArcDirection } from "../types/geometry";
import {
  isConditionalGroupElement,
  isForGroupElement,
  isLineLikeElement,
  isContainerElement,
  elementTypesWithoutOwnDrawableGeometry,
  directNumericRecordIterationValueIdFor,
  moduleRecordCollectionBinderFieldIdForPath,
  elementDisplayName,dslRequiredValueTypeOf,isDslOptionalValueType,isScalarExpressionTypeAssignable,scalarValueMatchesType
} from "@nuinuicad/nui-language";
import {
  activityAllowsEvaluation,
  activityAllowsDrawing,
  effectiveElementActivity,
  effectiveElementActivityByRuntime,
  effectiveDrawingModifierResolutionsByRuntime,
  effectiveDrawingModifierRuntimeById,
  effectiveDrawingModifierStrokeByRuntime
} from "@nuinuicad/nui-language";
import type { EvaluationResultWithDrawingModifierInspection } from "../model/drawingModifierInspection";
import { geometryError, numericError } from "./evaluationContext";
import { evaluateElement } from "./elementEvaluators";
import { resolveMirrorCopyGroupPaint, type MirrorCopyPreviewEvaluationContext } from "./symmetricCopyLineEvaluator";
import type { MirrorCopyPreview } from "./evaluationTypes";
import {
  expandForGroupIteration,
  forGroupGeneratedElementId,
  forGroupRangeValues,
  forGroupOwnedTemplateElements,
  forGroupTemplateDescendantIds,
  type ForGroupIterationBinding
} from "./forGroupExpansion";
import type { ScalarProgram } from "@nuinuicad/nui-language";
import type { BindingVersionGraph } from "@nuinuicad/nui-language";
import {
  createDocumentLinearScalarBindingResolver,
  createDocumentScalarBindingResolver,
  geometryCollectionLengthForNode,
  geometryCollectionMatchSelection,
  selectedGeometryCollectionBindings,
  withGeometryCollectionMatchBindings,
  resolveGeometryCollectionMemberForNode,
  resolveDocumentGeometryProperty,
  resolveDependentStylePaint,
  generatedOccurrenceRowFor,
  resolveDocumentGeometryTarget,
  type ScalarIterationInspectionObserver
} from "./scalarProgramEvaluation";
import {
  groupPropertyBindingRuntimeEntriesByElement,
  materializePropertyBoundElement,
  type PropertyBindingRuntimeEntry
} from "./propertyBindingRuntime";
import {
  groupNumericBindingRuntimeEntriesByElement,
  materializeNumericBindingElement,
  materializeSelectedLegacyNumericBindingElement,
  type NumericBindingRuntimeEntry,
  type TransformationNumericBindingRuntimeEntry
} from "./numericBindingRuntime";
import { resolveConditionalGroupCondition } from "./controlBooleanRuntime";
import type { TypedScalarExpression } from "@nuinuicad/nui-language";
import type { ConditionEvaluationTrace } from "../scalars/conditionEvaluationTrace";
import { typedDependencyScalarControllerBranch, type ScalarEvaluation } from "@nuinuicad/nui-language";
import type { TextTemplateAst } from "@nuinuicad/nui-language";
import type { BindingId } from "@nuinuicad/nui-language";
import type { ForGroupExecutionOwner } from "../scalars/forGroupMutationControl";
import { isDocumentDependencyScheduledVersion, type ForGroupExecutionStatement,type RetainedOrderedFrameSelection,type RetainedOrderedFrameContext } from "../scalars/linearMutationEvaluator";
import { degreesToRadians, normalizeDegrees360 } from "@nuinuicad/nui-language";
import { inlineRecordCollectionMemberId, moduleCollectionValueIdFor, recordValueCollectionIdFor, rootIterationRecordAliasValueId, createRecordIterationFrameResolver, createRecordIterationSourceIndex, createRecordIterationMemberSourceResolver, recordIterationSourceAuthorityFor, recordIterationSourceProofIds, type RecordIterationFrameReceipt } from "@nuinuicad/nui-language";
import type { ModuleMaterialization } from "@nuinuicad/nui-language";
import type { GeometryValueProgram } from "@nuinuicad/nui-language";
import {
  transformationStageKey,
  type TransformationRecipe,
  type TransformationTargetSelector
} from "@nuinuicad/nui-language";
import { encodeIdentityTuple } from "@nuinuicad/nui-language/document";
import type { TypedTransformationDependencyPlan } from "@nuinuicad/nui-language";
import type { NumericValue } from "@nuinuicad/nui-language";
import { geometryValueOccurrenceKey, compareGeometryValueOccurrences } from "@nuinuicad/nui-language";
import type {
  ComputedGeometryValue,
  ComputedGeometryValueEntry,
  GeometryValueEvaluationError
} from "./evaluationTypes";
import { arcGeometryKernel, bezierBulgePointGeometryKernel, bezierExtremePointGeometryKernel, bezierGeometryKernel, commonTangentGeometryKernel, coordinateGeometryKernel, divisionPointGeometryKernel, offsetLineGeometryValueKernel, offsetPointGeometryKernel, polarLineGeometryKernel, polarPointGeometryKernel, polylineGeometryKernel, segmentGeometryKernel, tangentOffsetPointGeometryKernel, throughArcGeometryKernel, type StructuralPoint } from "./geometryValueKernels";
import { buildOffsetLineGeometry } from "./offsetPaths";
import { isFillEligibleClosedPath, isLineLikeGeometry, isLineLikeGeometryInput, pointAtDistanceFromEndpoint } from "./linePaths";
import { copyPathGeometry, transformPoint } from "./copyPathGeometry";
import { sourceSegmentsForGeometry } from "./offsetSourceSegments";
import { joinedPathGeometryValueKernel } from "./joinedPathGeometryValue";
import { findLineIntersections, isSelfIntersectingClosedPath } from "./lineIntersections";
import { evaluateTypedExpression as evaluateTypedExpressionWithoutDemand, evaluateTypedExpressionWithGeometryDemands, GeometryMaterializationDemand, type GeometryBuiltinTargetLookupResult } from "../scalars/expressionEvaluator";
import {
  buildTypedDependencyGraph,
  resolveTypedDependencyGraphRuntime,
  setParameterValue,
  typedDependencyBindingHasActiveGeometryPrerequisite,
  typedDependencyControllerCandidates,
  typedDependencyEndpointId,
  typedDependencyEdgeIdentity,
  orderedGeneratedReadOwnsStage,
  type TypedDependencyGraph
} from "@nuinuicad/nui-language";
import { computedReferencePathValue, evaluateNumericValue } from "./numericExpressionsRuntime";
import { resolveDerivedPoint,isPointAnchorInput,pointAnchorForGeometryInputTarget,selectedCollectionPointTarget } from "../model/pointAnchorsRuntime";

export type EvaluateElementsOptions = {
  evaluationLimitIndex?: number;
  inspectionSelector?: ScalarInspectionSelector;
  /** Selected compiler proof; the Rust boundary projects only its bounded address, never the AST. */
  graphLineInspection?: NonNullable<DslEvaluationResultTarget["graphLineRead"]>;
  localLoopInspectionSelector?: LocalLoopInspectionSelector;
  generatedLegacyRangeInspection?: GeneratedLegacyRangeInspection;
  generatedLegacyRangeSelector?: GeneratedLegacyRangeSelector;
  moduleLoopInspectionBatchSelector?: ModuleLoopInspectionBatchSelector;
  /** Compiler-resolved dependency-first element order. */
  evaluationOrder?: readonly ElementId[];
  /** The complete compiler-owned graph, including conditional activation facts. */
  typedDependencyGraph?: TypedDependencyGraph;
  /** Compiled declarative transformation recipes, kept outside drawable elements. */
  transformationRecipes?: readonly TransformationRecipe[];
  /** Compiler-owned recipe/stage readiness facts shared with Rust. */
  transformationDependencyPlans?: readonly TypedTransformationDependencyPlan[];
  /** Compiled document-level drawing style definitions. */
  drawingModifiers?: readonly DrawingModifierDefinition[];
  /**
   * Task 19's compiled declaration program. Task 20 evaluates it (via
   * createDocumentScalarBindingResolver) on this TS reference path only -
   * evaluateElementsWithRust calls the Rust `evaluate_document` command
   * directly && never runs this function, so Rust has no equivalent output
   * until Task 21 gives it one.
   */
  scalarProgram?: ScalarProgram;
  /** Task 30 graph; Task 31 consumes it only when it contains a linear set. */
  bindingVersions?: BindingVersionGraph;
  /** Existing compiled element ID -> source statement mapping; never inferred from element order. */
  statementInfoByElementId?: ReadonlyMap<ElementId, Pick<StatementInfo, "statementIndex"> & Partial<Pick<StatementInfo, "enclosing" | "sourceRevision">>>;
  /** Task 5 runtime-only source execution positions for materialized module elements. */
  sourceExecutionPositionByElementId?: ReadonlyMap<ElementId, number>;
  /** Inner scalar execution order for materialized module occurrences. */
  scalarExecutionPositionByElementId?: ReadonlyMap<ElementId, number>;
  statementIdByStatementIndex?: ReadonlyMap<number, string>;
  /** Task 33's completed static join from conditional element id to owner statement id. */
  conditionalOwnerStatementIdByElementId?: ReadonlyMap<ElementId, string>;
  /** Task 35's compiled stable join; never inferred from element array order. */
  forGroupMutationOwnerByElementId?: ReadonlyMap<ElementId, ForGroupExecutionOwner>;
  /** Explicit joins for materialized module control owners. */
  moduleConditionalOwnerStatementIdByElementId?: ReadonlyMap<ElementId, string>;
  moduleForGroupExecutionOwnerByElementId?: ReadonlyMap<ElementId, ForGroupExecutionOwner>;
  moduleMaterialization?: ModuleMaterialization;
  /** Exact compiler-admitted calculation-only call IDs. Empty/absent keeps
   * ordinary instance evaluation. The actual DSL cutover supplies this later. */
  calculationOnlyModuleIds?: ReadonlySet<ElementId>;
  /** A request-local, exact compiler endpoint admitted by Source inspection/Reveal. */
  calculationOnlyQueryEndpointId?: string;
  calculationOnlyQueryEndpointIds?: readonly string[];
  moduleParameterOccurrenceRequests?: readonly import("@nuinuicad/nui-language").ModuleParameterOccurrenceRequest[];
  /** Compiler-resolved read-only line/path consumer targets. */
  /** Ordered authored join slots captured from the currently compiled document. */
  compiledJoinPathSlotsByElementId?: ReadonlyMap<ElementId, readonly string[]>;
  geometryInputTargetsByElementId?: ReadonlyMap<ElementId, ReadonlyMap<string, GeometryInputTarget | readonly GeometryInputTarget[]>>;
  geometryCollectionNodesByValueId?: ReadonlyMap<string, import("../types/geometry").GeometryInputCollectionNode>;
  optionalGeometryIterationSources?: ReadonlyMap<string, import("@nuinuicad/nui-language").OptionalGeometryIterationSource>;
  /** Compiled immutable geometry values; never converted into elements. */
  geometryValueProgram?: GeometryValueProgram;
  extractFailureIsolation?: import("./extractFailureIsolation").ExtractFailureIsolation;
  /**
   * Schema-driven elementId-keyed property sources (already re-keyed from
   * CompiledDslDocument.propertyBindings by
   * propertyBindingRuntime.ts's buildPropertyBindingRuntimeEntries - never
   * built here). Requires `scalarProgram` to also be present; see the throw
   * below for why that combination is a caller-contract violation rather
   * than a silent no-op.
   */
  propertyBindingEntries?: readonly PropertyBindingRuntimeEntry[];
  /** General numeric parameter occurrences compiled to BindingId slots. */
  numericBindingEntries?: readonly NumericBindingRuntimeEntry[];
  /** Transformation operation numeric inputs, keyed by recipe id and exact
   * operation path. */
  transformationNumericBindingEntries?: readonly TransformationNumericBindingRuntimeEntry[];
  /**
   * Task 25's elementId-keyed typed boolean conditions for `conditionalGroup`
   * (already re-keyed from CompiledDslDocument.conditionalGroupConditions by
   * controlBooleanRuntime.ts's buildConditionalGroupConditionsByElementId -
   * never built here). An element with no entry here uses its literal
   * `NumericValue` condition.
   */
  conditionalGroupConditionsByElementId?: ReadonlyMap<ElementId, TypedScalarExpression>;
  /**
   * Task 27's elementId-keyed compiled TextTemplateAst (already re-keyed by
   * textTemplateRuntime.ts's buildTextTemplateEntriesByElementId - never
   * built here). Unlike every entry above, this does NOT require
   * `scalarProgram`: Task 26's compileTextTemplates runs for every nui 1
   * document regardless of typed declarations, so an all-numeric-hole
   * template can be present with no scalarProgram at all.
   */
  textTemplateEntriesByElementId?: ReadonlyMap<ElementId, TextTemplateAst>;
  /**
   * Task 27's elementId-keyed bare `@binding` `text.text` property source
   * (already re-keyed from textTemplateRuntime.ts's
   * buildTextPropertyBindingRuntimeEntries). Requires `scalarProgram`, like
   * propertyBindingEntries above - a bound reference
   * always implies a typed declaration exists.
   */
  textPropertyBindingEntries?: readonly PropertyBindingRuntimeEntry[];
};

type GeometryValueProgramNode = import("@nuinuicad/nui-language").GeometryValueProgramNode;


const geometryMutationTargetIds = (element: CadElement): ElementId[] => {
  const targetIds = (() => {
    switch (element.type) {
      case "edge":
        return [element.endpoint1.lineId, element.endpoint2.lineId];
      case "extendTrim":
        return [element.endpoint.lineId];
      case "pathReverse":
        return [element.targetLineId];
      case "move":
      case "symmetricMove":
        return element.baseLineIds;
      default:
        return [];
    }
  })();
  return Array.from(new Set(targetIds));
};

export const evaluateElements = (
  elements: CadElement[],
  options: EvaluateElementsOptions = {}
): EvaluationResultWithDrawingModifierInspection => {
  if (options.propertyBindingEntries?.length && !options.scalarProgram) {
    throw new Error(
      "evaluateElements: propertyBindingEntries was given without a scalarProgram - " +
        "a caller must always derive both from the same compiled document (see " +
        "propertyBindingRuntime.ts's buildPropertyBindingRuntimeEntries), never one without the other"
    );
  }
  if (options.numericBindingEntries?.length && !options.scalarProgram) {
    throw new Error("evaluateElements: numericBindingEntries was given without a scalarProgram");
  }
  if (options.conditionalGroupConditionsByElementId?.size && !options.scalarProgram) {
    throw new Error(
      "evaluateElements: conditionalGroupConditionsByElementId was given without a " +
        "scalarProgram - a caller must always derive these from the same compiled document (see " +
        "controlBooleanRuntime.ts), never one without the other"
    );
  }
  if (options.textPropertyBindingEntries?.length && !options.scalarProgram) {
    throw new Error(
      "evaluateElements: textPropertyBindingEntries was given without a scalarProgram - " +
        "a caller must always derive both from the same compiled document (see " +
        "textTemplateRuntime.ts's buildTextPropertyBindingRuntimeEntries), never one without the other"
    );
  }
  // textTemplateEntriesByElementId deliberately has no such guard: Task 26's
  // compileTextTemplates runs for every nui 1 document regardless of typed
  // declarations, so it can be non-empty with an all-numeric-hole template
  // && no scalarProgram at all - see EvaluateElementsOptions's doc comment.

  const evaluationLimitIndex = Math.min(
    Math.max(options.evaluationLimitIndex ?? elements.length, 0),
    elements.length
  );
  const eligibleElements = elements.slice(0, evaluationLimitIndex);
  const eligibleById = new Map(eligibleElements.map((element) => [element.id, element]));
  const dependencyGraph = options.transformationDependencyPlans
    ? undefined
    : buildTypedDependencyGraph({
    elements,
    elementIdByStatementIndex: new Map(
      elements.map((element, index) => [options.statementInfoByElementId?.get(element.id)?.statementIndex ?? index, element.id])
    ),
    transformationRecipes: options.transformationRecipes
  });
  const dependencyOrder = options.evaluationOrder ?? dependencyGraph?.evaluationOrder;
  const transformationDependencyPlans = options.transformationDependencyPlans ?? dependencyGraph?.transformationPlans ?? [];
  const evaluatedElements = dependencyOrder
    ? dependencyOrder.map((elementId) => eligibleById.get(elementId)).filter((element): element is CadElement => Boolean(element))
    : eligibleElements;
  const evaluatedElementIds = new Set(evaluatedElements.map((element) => element.id));
  const computedGeometry = new Map<ElementId, ComputedGeometry>();
  const consumedGeometryInputs = new Map<ElementId, import("./evaluationTypes").ConsumedGeometryInputReceipt>();
  const mirrorCopyPreviews: MirrorCopyPreviewEvaluationContext["mirrorCopyPreviews"] = new Map();
  const computedGeometryValues = new Map<import("@nuinuicad/nui-language").GeometryValueOccurrenceKey, ComputedGeometryValueEntry>();
  const explicitNoneGeometryValues = new Map<import("@nuinuicad/nui-language").GeometryValueOccurrenceKey, import("@nuinuicad/nui-language").GeometryValueOccurrence>();
  const lazyFrameGeometryValues = new Map(options.geometryValueProgram?.filter(entry => entry.lazy && entry.occurrence.mappedMemberIndex === undefined)
    .map(entry => [geometryValueOccurrenceKey(entry.occurrence), entry]));
  const geometryCarryValues = new Map<BindingId, GeometryBuiltinTargetLookupResult>();
  const geometryValueErrors: GeometryValueEvaluationError[] = [];
  const retiredGeometryValueErrors: GeometryValueEvaluationError[] = [];
  const preMutationGeometry = new Map<ElementId, ComputedGeometry>();
  const baseTransformationGeometry = new Map<ElementId, ComputedGeometry>();
  const transformationStageGeometry = new Map<string, ComputedGeometry>();
  const geometryMutationExecutions: GeometryMutationExecution[] = [];
  const instanceBaseGeometry = new Map<ElementId, ComputedGeometry[]>();
  const instanceSnapshots = [...(options.moduleMaterialization?.instanceBaseGeometrySnapshots ?? [])];
  const moduleDemand=createModuleDemandExecution(options,elements);
  const capturedInstanceIds = new Set<ElementId>();
  const moduleInstanceIdsWithinEvaluationLimit = new Set(instanceSnapshots
    .filter((snapshot) => evaluatedElementIds.has(snapshot.instanceId) &&
      snapshot.descendantIds.every((id) => evaluatedElementIds.has(id)))
    .map((snapshot) => snapshot.instanceId));
  const completedModuleInstanceIds = new Set<ElementId>();
  const failedModuleInstanceIds = new Set<ElementId>();
  const completedElementIds = new Set<ElementId>();
  const failedElementIds = new Set<ElementId>();
  const evaluationLimitExcludedElementIds = new Set<ElementId>();
  const errors: DependencyError[] = [];
  const warnings: EvaluationWarning[] = [];
  const elementsById = new Map(elements.map((element) => [element.id, element]));
  const runtimeElementsById = new Map(elementsById);
  const runtimeElements = [...evaluatedElements];
  const generatedRuntimeIndexes = moduleDemand && new Map<ElementId,number>();
  let drawingModifierRuntime = effectiveDrawingModifierRuntimeById(
    elements,
    options.drawingModifiers
  );
  let activities = effectiveElementActivityByRuntime(drawingModifierRuntime);
  let effectiveDrawingModifierResolutions = new Map(
    effectiveDrawingModifierResolutionsByRuntime(drawingModifierRuntime)
  );
  let effectiveVisibleIds = new Set(elements
    .filter((element) => evaluatedElementIds.has(element.id) &&
      activityAllowsDrawing(effectiveElementActivity(element, activities).activity))
    .map((element) => element.id));
  let baseEffectiveEnabledIds = new Set(elements
    .filter((element) => evaluatedElementIds.has(element.id) &&
      activityAllowsEvaluation(effectiveElementActivity(element, activities).activity))
    .map((element) => element.id));
  let disabledByGroupId = new Map<ElementId, ElementId>(
    elements.flatMap((element) => {
      const disabledBy = effectiveElementActivity(element, activities).disabledByElementId;
      const disabledByElement = disabledBy ? elementsById.get(disabledBy) : undefined;
      return disabledBy && disabledByElement && isContainerElement(disabledByElement)
        ? [[element.id, disabledBy] as const]
        : [];
    })
  );
  const conditionalGroupStates = new Map<ElementId, "then" | "else" | null>();
  const conditionInactiveElementIds = new Set<ElementId>();
  const conditionEvaluationTraces = new Map<ElementId, ConditionEvaluationTrace>();
  const effectiveEnabledIds = new Set<ElementId>();
  const templateDescendantIds = forGroupTemplateDescendantIds(elements);
  // Publication only. Snapshot-reader edges include transitive scheduling
  // fences. Project direct inputs into the live frame and append selected
  // scalar reads at the lookup boundary, without evaluating guards again.
  const actualReads = moduleDemand ? new ActualReads() : undefined;
  const generatedInputs = (template: ElementId, id: ElementId, frame: ReadonlyMap<ElementId, ElementId>) => {
    if (!moduleDemand || !options.typedDependencyGraph) return;
    const inputs = actualReads!.inputs.get(`element:${id}`) ?? new Set<string>();
    for (const edge of options.typedDependencyGraph.directByEndpointId.get(`element:${template}`) ?? []) {
      const target = edge.to;
      if (target.kind === "module-occurrence" || edge.requiredness === "conditional" ||
          !moduleDemand.allowsEdge(edge) || edge.generatedOccurrenceDemands?.length) continue;
      const owner = target.kind === "geometry-stage" ? target.ownerId : target.kind === "element" ? target.id : undefined;
      if (owner === undefined) inputs.add(actualReads!.frameInput(typedDependencyEndpointId(target)));
      else if (!moduleDemand.sparseInstanceIds.has(owner)) {
        const runtimeId = frame.get(owner) ?? owner;
        inputs.add(`element:${runtimeId}`);
        if (target.kind === "geometry-stage")
          inputs.add(ActualReads.stageEndpoint(runtimeId, target.stagePath));
      }
    }
    actualReads!.inputs.set(`element:${id}`, inputs);
  };
  const forGroupGeneratedRows: EvaluationResult["forGroupGeneratedRows"] = [];
  // Demand expansion can re-enter an enclosing loop even when its child
  // template is ordinary. A replay must not shift flattened row ordinals.
  const publishedRowIds = moduleDemand && new Set<ElementId>();
  const publishedModuleOwners = new PublishedGeneratedModuleOwners();
  const publishGeneratedRow = (row: (typeof forGroupGeneratedRows)[number]) => {
    if (publishedRowIds?.has(row.generatedElementId)) return;
    publishedRowIds?.add(row.generatedElementId);
    forGroupGeneratedRows.push(row);
    publishedModuleOwners.publish(row);
  };
  const moduleParameterOccurrences = new Map<string, ElementId>();
  const parameterRequestsByInstance = new Map<ElementId, NonNullable<EvaluateElementsOptions["moduleParameterOccurrenceRequests"]>[number][]>();
  for (const request of options.moduleParameterOccurrenceRequests ?? []) {
    const requests = parameterRequestsByInstance.get(request.instanceId);
    if (requests) requests.push(request);
    else parameterRequestsByInstance.set(request.instanceId, [request]);
  }
  const forGroupExpectedOccurrenceCountByTemplateId = new Map<ElementId, number>();
  const scopedGeneratedExpectedCounts = new ScopedGeneratedExpectedCounts();
  // Only compiler-demanded binder/template pairs are retained. A publication
  // row is not a reached frame; the actual execution gate saves the value.
  const loopMemberTargetsByTemplate=new Map<ElementId,Map<BindingId,NonNullable<Extract<TypedScalarExpression,{kind:"loopMember"}>["runtime"]>>>();
  for(const demand of options.typedDependencyGraph?.loopMemberDemands??[]){
    if(demand.activation?.guards.some(guard=>guard.staticSelection==="unselected"))continue;
    const target=demand.target;
    const binders=loopMemberTargetsByTemplate.get(target.templateElementId)??new Map();
    binders.set(target.binderId,target);
    loopMemberTargetsByTemplate.set(target.templateElementId,binders);
  }
  type LoopMemberSnapshot =
    | {kind:"scalar";value:ScalarEvaluation}
    | {kind:"record";identity:string;value:import("../scalars/declarationEvaluator").ScalarProgramCollectionSnapshot;explicitNone:boolean}
    | {kind:"geometry";value:Exclude<GeometryBuiltinTargetLookupResult,{kind:"unavailable"}>|null};
  const loopMemberSnapshots=new Map<ElementId,Map<BindingId,LoopMemberSnapshot|null>>();
  const sameLoopMemberSnapshot=(left:LoopMemberSnapshot,right:LoopMemberSnapshot):boolean=>{
    if(left.kind!==right.kind)return false;
    if(left.kind==="record"&&right.kind==="record"){
      const a=left.value,b=right.value;
      return left.identity===right.identity&&left.explicitNone===right.explicitNone&&a.valueId===b.valueId&&
        a.localBindings.size===b.localBindings.size&&[...a.localBindings].every(([id,value])=>JSON.stringify(value)===JSON.stringify(b.localBindings.get(id)))&&
        (a.collectionCarrySnapshots?.size??0)===(b.collectionCarrySnapshots?.size??0)&&
        [...a.collectionCarrySnapshots??[]].every(([id,snapshot])=>b.collectionCarrySnapshots?.get(id)===snapshot);
    }
    return JSON.stringify(left)===JSON.stringify(right);
  };
  const loopMemberRow=(target:NonNullable<Extract<TypedScalarExpression,{kind:"loopMember"}>["runtime"]>,ordinal:number|null)=>{
    if(!loopMemberTargetsByTemplate.get(target.templateElementId)?.has(target.binderId))return {issueCode:"evaluation-collection-index-unavailable"} as const;
    const roster=generatedOrdinalRoster(target.templateElementId,forGroupGeneratedRows,elementsById,activeForGroupElementIdMap);
    if(!roster)return {issueCode:"evaluation-collection-index-unavailable"} as const;
    const selected=ordinal??(hasUniqueGeneratedOrdinal(roster,target.templateElementId,forGroupExpectedOccurrenceCountByTemplateId,scopedGeneratedExpectedCounts)?0:null);
    if(selected===null)return {issueCode:"evaluation-collection-index-unavailable"} as const;
    const row=roster.rows[selected];
    return row?{row}:{issueCode:"evaluation-collection-index-invalid"} as const;
  };
  const resolveLoopMember:import("../scalars/expressionEvaluator").ScalarLoopMemberResolver=(node,ordinal,sourceOrder)=>{
    const type=node.type??{kind:"number"} as const,target=node.runtime;
    const error=(issueCode:Extract<ScalarEvaluation,{status:"error"}>["issueCode"]):ScalarEvaluation=>({status:"error",type,issueCode});
    if(!target)return error("evaluation-collection-index-unavailable");
    const selected=loopMemberRow(target,ordinal);
    if("issueCode" in selected&&selected.issueCode)return error(selected.issueCode);
    const snapshot=selected.row&&loopMemberSnapshots.get(selected.row.generatedElementId)?.get(target.binderId);
    if(!snapshot)return error("evaluation-collection-index-unavailable");
    if(snapshot.kind==="scalar")return snapshot.value;
    if(snapshot.kind==="record"){
      const required=dslRequiredValueTypeOf(node.source.valueType);
      if(required?.kind!=="record"||required.identity!==snapshot.identity)return error("evaluation-runtime-value-type-mismatch");
      if(snapshot.explicitNone)return isDslOptionalValueType(type)?{status:"ok",type,value:{kind:"none"}}:error("evaluation-collection-index-unavailable");
      const fields=node.source.projectedRecordFieldPath??node.source.fieldOccurrences.map(site=>site.field),field=fields.at(-1);
      if(!field||node.source.geometryProperty)return error("evaluation-collection-index-unavailable");
      const owner=elementsById.get(target.binderOwnerElementId);
      const actualField=owner?.type==="forGroup"?owner.iterationRecordProjection?.fields.find(candidate=>{
        const path=candidate.fieldPath??[candidate];
        return path.length===fields.length&&path.every((part,i)=>part.recordStatementId===fields[i]!.recordStatementId&&part.fieldIndex===fields[i]!.fieldIndex);
      }):undefined;
      const result=scalarBindingResolver?.resolveCollectionRecordField?.(snapshot.value.valueId,0,
        {...field,type:actualField?.type??type,fieldPath:fields},sourceOrder,snapshot.value);
      if(!result)return error("evaluation-collection-index-unavailable");
      if(result.status==="error")return result;
      return isScalarExpressionTypeAssignable(result.type,type)&&scalarValueMatchesType(type,result.value)
        ?{...result,type}:error("evaluation-runtime-value-type-mismatch");
    }
    if(snapshot.value===null)return isDslOptionalValueType(type)?{status:"ok",type,value:{kind:"none"}}:error("evaluation-collection-index-unavailable");
    const value=node.source.geometryProperty&&computedReferencePathValue(snapshot.value,node.source.geometryProperty);
    return typeof value==="number"?{status:"ok",type,value:{kind:"number",value}}:error("evaluation-geometry-property-unavailable");
  };
  const resolveLoopMemberRecord:import("../scalars/declarationEvaluator").LoopMemberRecordResolver=(source,ordinal)=>{
    const selected=loopMemberRow(source.runtime,ordinal);
    const snapshot=selected.row&&loopMemberSnapshots.get(selected.row.generatedElementId)?.get(source.runtime.binderId);
    return snapshot?.kind==="record"&&snapshot.identity===source.typeIdentity?snapshot.value:undefined;
  };
  const resolveLoopMemberGeometry:NonNullable<import("./scalarProgramEvaluation").DocumentGeometryRuntime["resolveLoopMemberGeometry"]>=(target,ordinal)=>{
    if(!target.runtime)return undefined;
    const selected=loopMemberRow(target.runtime,ordinal);
    const snapshot=selected.row&&loopMemberSnapshots.get(selected.row.generatedElementId)?.get(target.runtime.binderId);
    if(snapshot?.kind!=="geometry")return undefined;
    if(snapshot.value===null)return target.source.projectedType.kind==="optional"?{kind:"unavailable",reason:"explicit-none"}:undefined;
    if(target.geometryType==="point"&&target.source.geometryPointKey)
      return resolveDerivedPoint(snapshot.value,target.source.geometryPointKey,runtimeElementsById)??undefined;
    return snapshot.value;
  };
  const retainedScopedOrdinalEvents = new RetainedScopedOrdinalEvents();
  const pendingScopedOrdinalConsumers = new Set<ElementId>();

  // Built whenever a scalarProgram is present, independent of whether any
  // property bindings exist - computedScalarBindings is Task 21's own
  // contract && must not depend on Task 23's property wiring.
  const linearMutationEnabled = options.bindingVersions?.requiresExecutionOrdering === true;
  // Geometry values and root declarations can request an ordered scalar
  // resolver without introducing a mutable source timeline.
  const linearMutationOrderingActive = linearMutationEnabled && Boolean(
    options.conditionalOwnerStatementIdByElementId?.size ||
    options.forGroupMutationOwnerByElementId?.size ||
    options.moduleConditionalOwnerStatementIdByElementId?.size ||
    options.moduleForGroupExecutionOwnerByElementId?.size ||
    options.bindingVersions?.immutableForGroups?.size ||
    options.bindingVersions?.moduleForGroupExecutionOwnersByStatementId?.size ||
    options.bindingVersions?.versions.some((version) =>
      version.predecessorId !== undefined || version.control.ownerChain.length > 0
    )
  );
  if (linearMutationEnabled && !options.statementInfoByElementId &&
    !options.sourceExecutionPositionByElementId && !options.scalarExecutionPositionByElementId) {
    throw new Error("evaluateElements: binding mutation requires compiled source execution positions");
  }
  const geometryCollectionNodesByValueId = new Map(options.geometryCollectionNodesByValueId ?? []);
  // An owner can re-enter inside an outer loop. Its captured generations must
  // remain distinct across those frames, while copied Node snapshots keep IDs.
  const geometryCollectionGenerationByOwner = new Map<string, number>();
  const attemptedGeometryValueOccurrences = new Set<import("@nuinuicad/nui-language").GeometryValueOccurrenceKey>();
  const generatedInputValues = new Map<string, ReadonlyMap<BindingId, ScalarEvaluation>>();
  const frameInputIdsByOwner = new Map<string, Set<BindingId>>();
  for (const version of options.bindingVersions?.versions ?? []) {
    if (!version.bindingId.startsWith("binding:numeric-construction-input:")) continue;
    // The innermost enclosing loop owns the slot even when a statement
    // condition is the innermost control owner.
    const owner = [...version.control.ownerChain].reverse().find(candidate => candidate.kind === "forGroup");
    if (!owner) continue;
    const ids = frameInputIdsByOwner.get(owner.ownerStatementId) ?? new Set<BindingId>();
    ids.add(version.bindingId);
    frameInputIdsByOwner.set(owner.ownerStatementId, ids);
  }
  const frameMapSourcesByOwner=new Map<string,Set<string>>();
  const sourceKey=(occurrence:import("@nuinuicad/nui-language").GeometryValueOccurrence)=>
    JSON.stringify([occurrence.sourceStatementId,occurrence.instancePath]);
  const collectFrameMapSources=(node:import("../types/geometry").GeometryInputCollectionNode):void=>{
    if(node.kind==="geometryValueMap"){
      for(const owner of node.frameOwnerIds??[]){
        const sources=frameMapSourcesByOwner.get(owner)??new Set<string>();
        sources.add(sourceKey({sourceStatementId:node.sourceStatementId,instancePath:node.instancePath}));
        frameMapSourcesByOwner.set(owner,sources);
      }
      if(node.source.kind==="node")collectFrameMapSources(node.source.node);
    }else if(node.kind==="if"){collectFrameMapSources(node.thenBranch);collectFrameMapSources(node.elseBranch);}
    else if(node.kind==="match")node.arms.forEach(arm=>collectFrameMapSources(arm.value));
    else if(node.kind==="coalesce"){collectFrameMapSources(node.leftBranch);collectFrameMapSources(node.rightBranch);}
  };
  geometryCollectionNodesByValueId.forEach(collectFrameMapSources);
  const resetLazyGeometryFrame = (ownerStatementId: string, publishCompletedFrameErrors: boolean) => {
    const occurrences=geometryValueProgram.filter(entry=>entry.frameOwnerIds?.includes(ownerStatementId)).map(entry=>entry.occurrence);
    const mapSources=frameMapSourcesByOwner.get(ownerStatementId);
    if(mapSources){
      const owns=(occurrence:import("@nuinuicad/nui-language").GeometryValueOccurrence)=>occurrence.mappedMemberIndex!==undefined&&
        occurrence.runtimeGeneration===undefined&&mapSources.has(sourceKey(occurrence));
      for(const row of computedGeometryValues.values())if(owns(row.occurrence))occurrences.push(row.occurrence);
      for(const row of geometryValueErrors)if(owns(row.occurrence))occurrences.push(row.occurrence);
    }
    for (const key of new Set(occurrences.map(geometryValueOccurrenceKey))) {
      computedGeometryValues.delete(key);
      attemptedGeometryValueOccurrences.delete(key);
      explicitNoneGeometryValues.delete(key);
      const retired: GeometryValueEvaluationError[] = [];
      for (let index = geometryValueErrors.length - 1; index >= 0; index -= 1) {
        if (geometryValueOccurrenceKey(geometryValueErrors[index]!.occurrence) === key) retired.push(...geometryValueErrors.splice(index, 1));
      }
      if(publishCompletedFrameErrors)retiredGeometryValueErrors.push(...retired.reverse());
    }
  };
  const activeIterationRecordValues = new Map<string, import("../scalars/declarationEvaluator").ScalarProgramCollectionSnapshot>();
  // Validate every compiled frame structurally before any member or loop
  // body is evaluated. Invalid or foreign authorities cannot be hidden by
  // unused bindings, empty arrays, disabled branches, or the evaluation limit.
  const recordFrameAuthorityByOwner=new Map<string,NonNullable<NonNullable<typeof options.bindingVersions>["recordIterationSourceAuthority"]>[number]>();
  const validatedRecordFrames=new Map<string,RecordIterationFrameReceipt>();
  const requiredRecordFrameOwners=new Set<string>();
  const invalidRecordFrameOwners=new Set<string>();
  let foreignRecordAuthority=false;
  for(const authority of options.bindingVersions?.recordIterationSourceAuthority??[]){
    const foreign=elementsById.get(authority.ownerElementId)?.type!=="forGroup";
    if(foreign)foreignRecordAuthority=true;
    if(foreign||recordFrameAuthorityByOwner.has(authority.ownerElementId))invalidRecordFrameOwners.add(authority.ownerElementId);
    recordFrameAuthorityByOwner.set(authority.ownerElementId,authority);
  }
  // The required nested Record projection consumes its actual static
  // parent cardinality. An ordered local primitive uses the same authored
  // relation retained by the existing binding-version owner chain.
  const rootRecordCandidates=elements.filter(child=>child.type==="forGroup"&&!!child.iterationRecordProjection&&
    child.iterationElementValueType?.kind==="record"&&!options.moduleForGroupExecutionOwnerByElementId?.has(child.id));
  const candidateIds=new Set(rootRecordCandidates.map(child=>child.id));
  const orderedRecordOwners=new Map<string,{owner:Extract<import("@nuinuicad/nui-language").BindingControlOwner,{kind:"forGroup"}>;parentId:string|undefined}|null>();
  if(candidateIds.size)for(const version of options.bindingVersions?.versions??[]){
    let parentId:string|undefined;
    for(const owner of version.control.ownerChain){
      if(owner.kind!=="forGroup")continue;
      if(candidateIds.has(owner.ownerStatementId)){
        const previous=orderedRecordOwners.get(owner.ownerStatementId);
        if(previous===null||previous&&(previous.parentId!==parentId||previous.owner.scopeId!==owner.scopeId||
            previous.owner.exitSourceOrder!==owner.exitSourceOrder||previous.owner.iterationBindingId!==owner.iterationBindingId))
          orderedRecordOwners.set(owner.ownerStatementId,null);
        else orderedRecordOwners.set(owner.ownerStatementId,{owner,parentId});
      }
      parentId=owner.ownerStatementId;
    }
  }
  const cardinalityFrameParents=new Set<string>();
  let orderedRecordNestedEvidence:{nonLeaf:Set<ElementId>;cyclic:boolean}|undefined;
  let orderedEmptyRootIntervals:{start:number;end:number}[]|undefined;
  const orderedRecordNestedCensus=()=>{
    const nonLeaf=new Set<ElementId>(),visited=new Set<ElementId>();
    let cyclic=false;
    for(const candidate of elements){
      if(candidate.type!=="forGroup")continue;
      const path=new Set<ElementId>([candidate.id]);
      let parent=candidate.parentGroupId;
      while(parent){
        if(path.has(parent)){cyclic=true;break;}
        if(visited.has(parent))break;
        path.add(parent);
        const ancestor=elementsById.get(parent);
        if(ancestor?.type==="forGroup")nonLeaf.add(parent);
        parent=ancestor?.parentGroupId;
      }
      path.delete(candidate.id);
      for(const id of path)visited.add(id);
    }
    return {nonLeaf,cyclic};
  };
  for(const child of rootRecordCandidates){
    if(child.type!=="forGroup")continue;
    const owner=options.forGroupMutationOwnerByElementId?.get(child.id);
    const authored=orderedRecordOwners.get(child.id);
    const canonicalOwner=owner?.elementId===child.id&&owner.ownerStatementId===child.id&&
      (!authored||authored.owner.scopeId===owner.scopeId&&authored.owner.exitSourceOrder===owner.exitSourceOrder&&
        (authored.owner.iterationBindingId??`binding:iteration:${child.id}`) === (owner.iterationBindingId??`binding:iteration:${child.id}`))?owner:undefined;
    const plan=options.bindingVersions?.immutableForGroups?.get(child.id);
    const carryIds=[...(plan?.carries??[]),...(plan?.geometryCarries??[]),...(plan?.collectionCarries??[]),
      ...(plan?.geometryCollectionCarries??[])].map(carry=>carry.bindingId);
    const prefix=`binding:${child.id}:carry:`;
    const actualCarry=!!canonicalOwner&&plan?.ownerStatementId===child.id&&
      (!plan.executionOwner||plan.executionOwner.scopeId===canonicalOwner.scopeId&&plan.executionOwner.exitSourceOrder===canonicalOwner.exitSourceOrder)&&
      carryIds.length>0&&new Set(carryIds).size===carryIds.length&&carryIds.every(id=>id.startsWith(prefix)&&
        /^(0|[1-9][0-9]*)(:field:[^.:]+(?:\.[^.:]+)*)?$/u.test(id.slice(prefix.length)));
    if(actualCarry){
      // The ordered Record child can require the existing empty plan of
      // its otherwise generic root Record parent. Its validated literal
      // cardinality (including zero) is still required without a field read.
      const parent=child.parentGroupId?elementsById.get(child.parentGroupId):undefined;
      const parentOwner=parent&&options.forGroupMutationOwnerByElementId?.get(parent.id);
      const parentPlan=parent&&options.bindingVersions?.immutableForGroups?.get(parent.id);
      const requiredParent=plan?.executionOwner?.requiredDirectParentOwnerStatementId;
      const order=(id:ElementId)=>options.scalarExecutionPositionByElementId?.get(id)??
        options.statementInfoByElementId?.get(id)?.statementIndex??options.sourceExecutionPositionByElementId?.get(id);
      const directLiteral=(element:typeof child)=>!!element.iterationSourceValueId&&
        element.recordIterationFrame?.literalValueId===element.iterationSourceValueId&&
        element.recordIterationFrame.sourceValueId===element.iterationSourceValueId&&!element.recordIterationFrame.selectedLeaves;
      const isStaticEmptyParent=(id:ElementId)=>{
        const element=elementsById.get(id),execution=options.forGroupMutationOwnerByElementId?.get(id);
        const immutable=options.bindingVersions?.immutableForGroups?.get(id);
        return element?.type==="forGroup"&&!element.parentGroupId&&!element.carries?.length&&
          (!element.iterationSource||element.iterationElementValueType?.kind==="record"&&directLiteral(element))&&
          execution?.ownerStatementId===id&&execution.elementId===id&&immutable?.ownerStatementId===id&&
          !immutable.carries.length&&!immutable.geometryCarries?.length&&!immutable.collectionCarries?.length&&
          !immutable.geometryCollectionCarries?.length;
      };
      if(requiredParent===undefined&&directLiteral(child)){
        const candidateParent=child.parentGroupId??authored?.parentId;
        const childStart=order(child.id);
        let enclosedWithoutEdge=false;
        if(!candidateParent&&childStart!==undefined&&canonicalOwner){
          // Prefix maxima over sorted canonical empty root owner intervals:
          // avoid repeated whole-document scans for ordinary root carries.
          if(!orderedEmptyRootIntervals){
            orderedEmptyRootIntervals=[...options.forGroupMutationOwnerByElementId?.values()??[]].flatMap(parent=>{
              const start=order(parent.elementId);
              return isStaticEmptyParent(parent.elementId)&&start!==undefined?[{start,end:parent.exitSourceOrder}]:[];
            }).sort((a,b)=>a.start-b.start);
            let furthest=0;
            for(const interval of orderedEmptyRootIntervals){furthest=Math.max(furthest,interval.end);interval.end=furthest;}
          }
          let lo=0,hi=orderedEmptyRootIntervals.length;
          while(lo<hi){const mid=(lo+hi)>>>1;if(orderedEmptyRootIntervals[mid]!.start<childStart)lo=mid+1;else hi=mid;}
          enclosedWithoutEdge=lo>0&&orderedEmptyRootIntervals[lo-1]!.end>=canonicalOwner.exitSourceOrder;
        }
        if(candidateParent&&isStaticEmptyParent(candidateParent)||enclosedWithoutEdge){
          const evidence=orderedRecordNestedEvidence??=orderedRecordNestedCensus();
          if(!evidence.cyclic&&!evidence.nonLeaf.has(child.id)){
            invalidRecordFrameOwners.add(child.id);
            continue;
          }
        }
      }
      const parentEvidence=requiredParent!==undefined?(orderedRecordNestedEvidence??=orderedRecordNestedCensus()):undefined;
      if(requiredParent!==canonicalOwner?.requiredDirectParentOwnerStatementId||
        requiredParent!==undefined&&(authored===null||authored&&authored.parentId!==requiredParent||
          child.parentGroupId!==requiredParent||!isStaticEmptyParent(requiredParent)||!directLiteral(child)||
          parentEvidence?.cyclic||parentEvidence?.nonLeaf.has(child.id))){
        invalidRecordFrameOwners.add(child.id);
        continue;
      }
      if(parentOwner&&canonicalOwner&&parent){
        const parentStart=order(parent.id),childStart=order(child.id);
        if(parentOwner.ownerStatementId!==parent.id||parentOwner.elementId!==parent.id||
          parentStart===undefined||childStart===undefined||parentStart>=childStart||
          childStart>canonicalOwner.exitSourceOrder||canonicalOwner.exitSourceOrder>parentOwner.exitSourceOrder){
          invalidRecordFrameOwners.add(child.id);
          continue;
        }
      }
      if(parent?.type==="forGroup"&&!parent.parentGroupId&&parent.iterationSource&&
        parent.iterationElementValueType?.kind==="record"&&!parent.carries?.length&&
        parentOwner?.ownerStatementId===parent.id&&parentOwner.elementId===parent.id&&
        parentPlan?.ownerStatementId===parent.id&&parentPlan.executionOwner?.scopeId===parentOwner.scopeId&&
        parentPlan.executionOwner.exitSourceOrder===parentOwner.exitSourceOrder&&
        !parentPlan.carries.length&&!parentPlan.geometryCarries?.length&&!parentPlan.collectionCarries?.length&&
        !parentPlan.geometryCollectionCarries?.length)cardinalityFrameParents.add(parent.id);
      continue;
    }
    const parentId=authored?.parentId??child.parentGroupId;
    if(!parentId&&!child.parentGroupId&&authored!==null)continue;
    if(authored===null||authored&&(!canonicalOwner||authored.parentId!==child.parentGroupId)||
        owner&&!authored||carryIds.length)invalidRecordFrameOwners.add(child.id);
    const parent=parentId?elementsById.get(parentId):undefined;
    if(parent?.type==="forGroup"&&!parent.parentGroupId&&parent.iterationSource)cardinalityFrameParents.add(parent.id);
  }
  if(cardinalityFrameParents.size||recordFrameAuthorityByOwner.size||elements.some(element=>element.type==="forGroup"&&(element.recordIterationFrame||element.iterationElementValueType?.kind==="record"||element.iterationElementValueType?.kind==="optional"&&element.iterationElementValueType.valueType.kind==="record"))){
    const values=options.scalarProgram?.collectionValues??[];
    const sourceIndex=createRecordIterationSourceIndex(values);
    const resolveRecordFrame=createRecordIterationFrameResolver(values);
    const resolveMemberSources=createRecordIterationMemberSourceResolver(values);
    for(const element of elements){
      if(element.type!=="forGroup")continue;
      const authority=recordFrameAuthorityByOwner.get(element.id),receipt=element.recordIterationFrame;
      const type=element.iterationElementValueType;
      const nominal=type?.kind==="optional"?type.valueType:type;
      const owner=options.forGroupMutationOwnerByElementId?.get(element.id)??options.moduleForGroupExecutionOwnerByElementId?.get(element.id);
      const bindingId=owner?.iterationBindingId??`binding:iteration:${element.id}`;
      const requiresLiteralCardinality=cardinalityFrameParents.has(element.id);
      const derived=element.iterationSourceValueId&&element.iterationSource&&element.iterationSourceOrder!==undefined&&nominal?.kind==="record"&&nominal.identity&&!element.iterationRecordProjection?.optionalMemberValueIds
        ?resolveRecordFrame(element.iterationSourceValueId,element.iterationSourceOrder,bindingId,nominal.identity,!!element.iterationRecordProjection,type?.kind==="optional",requiresLiteralCardinality)
        :null;
      const required=requiresLiteralCardinality||!!authority||!!receipt||!!derived||!!(element.iterationSourceValueId&&nominal?.kind==="record"&&nominal.identity&&(sourceIndex.duplicate||sourceIndex.requiresFrame(element.iterationSourceValueId,nominal.identity)));
      if(!required)continue;
      requiredRecordFrameOwners.add(element.id);
      if(derived&&authority&&receipt&&!sourceIndex.duplicate&&!invalidRecordFrameOwners.has(element.id)&&Number.isFinite(derived.sourceOrder)&&derived.sourceOrder>=0&&JSON.stringify(authority)===JSON.stringify(recordIterationSourceAuthorityFor(element.id,element.iterationSource!,derived,resolveMemberSources(recordIterationSourceProofIds(derived))))&&JSON.stringify(derived)===JSON.stringify(receipt)){
        validatedRecordFrames.set(element.id,derived);
      }else invalidRecordFrameOwners.add(element.id);
    }
  }
  if(invalidRecordFrameOwners.size)for(const id of invalidRecordFrameOwners){
    const owner=elementsById.get(id)??elements.find(element=>element.type==="forGroup")??elements[0];
    if(owner)errors.push(geometryError(owner,"Record反復の参照元を確認できません。"));
    else errors.push({elementId:id,elementName:"Record反復",missingDependencyId:id,message:"Record反復の参照元を確認できません。"});
  }
  const generatedReadAvailability=instanceSnapshots.length&&options.typedDependencyGraph&&elements.some(element=>element.type==="forGroup")
    ?createGeneratedReadAvailability({
      elements:elementsById,snapshots:instanceSnapshots,graph:options.typedDependencyGraph,
      bindingIds:new Set(options.bindingVersions?.versions.map(version=>version.bindingId)??options.scalarProgram?.statements.map(row=>row.bindingId)??[]),
      orderedBindingIds:new Set(options.bindingVersions?.versions.filter(version=>version.control.ownerChain.some(owner=>owner.kind==="forGroup")).map(version=>version.bindingId)
        ??options.scalarProgram?.statements.filter(row=>row.iterationOwnerBindingId).map(row=>row.bindingId)??[]),
      facts:()=>conditionalBranchSelections,
      isCompleted:(group,instance)=>completedElementIds.has(group)&&!failedElementIds.has(group)&&!conditionInactiveElementIds.has(group)&&
        !evaluationLimitExcludedElementIds.has(group)&&moduleInstanceIdsWithinEvaluationLimit.has(instance)&&!failedModuleInstanceIds.has(instance)&&!conditionInactiveElementIds.has(instance),
      ...(moduleDemand?{isDemandEdgeActive:moduleDemand.allowsEdge,selectedDemands:moduleDemand.generatedSelections}:{})
    }):undefined;
  let retainedGuardProbe=false;
  const geometryRuntime = {
    resolveLoopMember,resolveLoopMemberGeometry,resolveLoopMemberRecord,
    actualReads,
    generatedReadAvailability,
    currentFrameElementIds:()=>activeForGroupElementIdMap,
    resolveIterationRecord: (aliasValueId: string) => {
      return activeIterationRecordValues.get(aliasValueId);
    },
    resolveIterationGeometryProperty: (
      reference: Extract<TypedScalarExpression, { kind: "geometryProperty" }>, sourceOrder: number
    ) => resolveGeometryPropertyForEvaluation(reference, sourceOrder),
    geometryValueErrors,
    attemptedGeometryValueOccurrences,
    lazyGeometryValueOccurrences: lazyFrameGeometryValues,
    serviceGeometryDemand: (demand: import("../scalars/expressionEvaluator").GeometryMaterializationDemand) => {
      if(retainedGuardProbe)throw demand;
      const key = geometryValueOccurrenceKey(demand.target.occurrence);
      if (computedGeometryValues.has(key) || attemptedGeometryValueOccurrences.has(key)) return;
      attemptedGeometryValueOccurrences.add(key);
      // The consuming scalar is already released by the canonical schedule.
      // Re-entering its source cursor here could execute another scalar that
      // reads this still-suspended occurrence. Reuse the entry evaluator's
      // existing in-frame path with the prepared binding snapshot instead.
      const previous = activeGeometryValueBindingLookup;
      activeGeometryValueBindingLookup = demand.lookupBinding ?? previous;
      try {
        if (demand.target.kind === "geometryValueMap") {
          materializeGeometryValueMapTarget(demand.target, demand.sourceOrder, true);
        } else {
          const entry = lazyFrameGeometryValues.get(key);
          if (entry) evaluateGeometryValueEntry(entry, demand.sourceOrder, true);
        }
      } finally { activeGeometryValueBindingLookup = previous; }
    },
    computedGeometry,
    baseTransformationGeometry,
    transformationStageGeometry,
    computedGeometryValues,
    explicitNoneGeometryValues,
    geometryCarryValues,
    elementsById: runtimeElementsById,
    get activities() { return activities; },
    resolveEffectiveStyle: (elementId: ElementId) => drawingModifierRuntime.get(elementId),
    resolveStyleBinding: (bindingId: BindingId) => scalarBindingLookupFor([])(bindingId),
    forGroupGeneratedRows,
    forGroupExpectedOccurrenceCountByTemplateId,
    scopedGeneratedExpectedCounts,
    generatedInputValues,
    geometryCollectionNodesByValueId
  };
  const evaluateTypedExpression: typeof import("../scalars/expressionEvaluator").evaluateTypedExpression = (expression, environment) =>
    evaluateTypedExpressionWithGeometryDemands(expression, environment, geometryRuntime.serviceGeometryDemand);
  const selectedTransformationGeometry = (
    elementId: ElementId,
    stagePath: readonly string[] | undefined
  ): ComputedGeometry | undefined => {
    actualReads?.stage(elementId, stagePath);
    if (!stagePath || stagePath.length === 0 || (stagePath.length === 1 && stagePath[0] === "final")) {
      return computedGeometry.get(elementId);
    }
    if (stagePath.length === 1 && stagePath[0] === "base") {
      return baseTransformationGeometry.get(elementId);
    }
    return transformationStageGeometry.get(transformationStageKey(elementId, undefined, stagePath));
  };
  const materializeStageResolvedReferences = (
    value: unknown,
    localVariableValues: Map<string, number>,
    localVariableNames: Map<string, string>
  ): unknown => {
    if (Array.isArray(value)) {
      return value.map((entry) => materializeStageResolvedReferences(entry, localVariableValues, localVariableNames));
    }
    if (!value || typeof value !== "object") return value;
    const candidate = value as Record<string, unknown>;
    if (
      candidate.kind === "expression" &&
      typeof candidate.expression === "string" &&
      Array.isArray(candidate.resolvedReferences) &&
      candidate.resolvedReferences.some((reference) => {
        const stagePath = (reference as { stagePath?: readonly string[] }).stagePath;
        return stagePath && stagePath.length > 0 && !(stagePath.length === 1 && stagePath[0] === "final");
      })
    ) {
      const evaluated = evaluateNumericValue({
        value: candidate as NumericValue,
        computedGeometry,
        baseTransformationGeometry,
        transformationStageGeometry,
        elementsById: runtimeElementsById,
        localVariables: localVariableValues,
        localVariableNames,
        elements: runtimeElements
      });
      if (evaluated.value !== undefined) return evaluated.value;
    }
    // A final-stage anchor is still the live referenced drawable. Only a
    // genuinely earlier stage is a coordinate snapshot, as in native
    // evaluation; erasing final identity loses endpoint ownership.
    const stagePath=Array.isArray(candidate.stagePath)?candidate.stagePath:undefined;
    const historicalStage=!!stagePath&&stagePath.length>0&&!(stagePath.length===1&&stagePath[0]==="final");
    if (candidate.mode === "reference" && typeof candidate.pointId === "string" && historicalStage) {
      const point = selectedTransformationGeometry(
        candidate.pointId,
        candidate.stagePath as readonly string[]
      );
      if (point?.kind === "point") return { mode: "coordinate", x: point.x, y: point.y };
    }
    if (candidate.mode === "derived" && typeof candidate.elementId === "string" &&
      typeof candidate.pointKey === "string" && historicalStage) {
      const point = resolveDerivedPoint(
        selectedTransformationGeometry(candidate.elementId, candidate.stagePath as readonly string[]),
        candidate.pointKey,
        runtimeElementsById
      );
      if (point) return { mode: "coordinate", x: point.x, y: point.y };
    }
    return Object.fromEntries(
      Object.entries(candidate).map(([key, entry]) => [
        key,
        materializeStageResolvedReferences(entry, localVariableValues, localVariableNames)
      ])
    );
  };
  let typedDependencyEndpointRankById = new Map<string, number>();
  let geometryValueEndpointRankById = new Map<string, number>();
  let activeDependencyProjection: ReturnType<typeof resolveTypedDependencyGraphRuntime> | undefined;
  let dependencyScheduleDirty = false;
  let bindingVersionDependencyExecutionPositionById = new Map<string, number>();
  let dependencyPrerequisiteEndpointIdsByVersionId = new Map<string, readonly string[]>();
  let dependencyScheduledPrerequisiteVersionIdsByVersionId = new Map<string, readonly string[]>();
  let pendingGeometryControllerBindingIds = new Set<string>();
  let scheduledPrerequisitesReadyForVersion: (versionId: string, readyVersionIds?: ReadonlySet<string>) => boolean = () => false;
  let dependencyReadyVersionIdsForSourceOrder: (sourceOrder: number) => ReadonlySet<string> = () => new Set();
  let dependencyExecutionPositionForSourceOrder = (
    _sourceOrder: number,
    currentPosition: number | undefined
  ): number | undefined => currentPosition;
  let endpointIsReady: (endpointId: string, visiting?: Set<string>) => boolean = () => false;
  const conditionalBranchSelections = new Map<string, string>();
  // Values of selected scalar controllers are scoped by the compiler's
  // complete controller identity, not by a binder name or source offset.
  const controllerEvaluations = new Map<string, ScalarEvaluation>();
  const lexicalControllerBindings = (guards:readonly import("@nuinuicad/nui-language").TypedDependencyActivationGuard[]) => {
    const locals = new Map<BindingId,ScalarEvaluation>();
    for(const guard of guards){
      if(guard.staticSelection==="unselected" || (guard.staticSelection!=="selected"&&conditionalBranchSelections.get(guard.controllerId)!==guard.branch))return undefined;
      if(!guard.controllerBinderId)continue;
      const selected=controllerEvaluations.get(guard.controllerId);
      if(selected?.status!=="ok"||selected.type.kind!=="optional"||selected.value.kind==="none")return undefined;
      const type=scalarTypeOfDslValueType(selected.type.valueType);
      if(!type)return undefined;
      locals.set(guard.controllerBinderId,{status:"ok",type,value:selected.value});
    }
    return locals;
  };
  const graphEdgeIsActive = (edge: NonNullable<TypedDependencyGraph>["edges"][number]): boolean => {
    if(moduleDemand&&!moduleDemand.allowsEdge(edge))return false;
    if (edge.requiredness !== "conditional" || !edge.activation) return true;
    return edge.activation.guards.every((guard) => {
      if (guard.staticSelection === "selected") return true;
      if (guard.staticSelection === "unselected") return false;
      return conditionalBranchSelections.get(guard.controllerId) === guard.branch;
    });
  };
  let earlyNumericDependencyVersionIds = new Set<string>();
  const setTypedDependencyEndpointRanks = (dependencyOrder: readonly string[]) => {
    typedDependencyEndpointRankById = new Map(dependencyOrder.map((id, index) => [id, index] as const));
    // A sparse literal leaf may have no instantaneous graph edge at all (a
    // temporal recurrence is its only consumer). It has no prerequisite and
    // may join the existing schedule before any ranked dependency.
    if(moduleDemand)for(const id of moduleDemand.sparseBindingIds){
      const key=`binding:${id}`;
      if(!typedDependencyEndpointRankById.has(key))typedDependencyEndpointRankById.set(key,-1);
    }
    const executionPositions = new Map<string, number>();
    dependencyPrerequisiteEndpointIdsByVersionId = new Map();
    const versions = options.bindingVersions?.versions ?? [];
    // A scalar with an unresolved geometry branch must remain in the existing
    // dependency schedule until its controller selects the active operands.
    const geometryControllers = options.typedDependencyGraph
      ? typedDependencyControllerCandidates(options.typedDependencyGraph, conditionalBranchSelections)
        .filter((candidate) => candidate.sourceEndpointId.startsWith("binding:") &&
          options.typedDependencyGraph!.directByEndpointId.get(candidate.sourceEndpointId)?.some((edge) =>
            edge.to.kind === "geometry-stage" || edge.to.kind === "geometry-value" || edge.to.kind === "element" || edge.to.kind === "module-occurrence"))
      : [];
    const geometryControllerBindingIds = new Set(geometryControllers.map((candidate) => candidate.sourceEndpointId.slice("binding:".length)));
    pendingGeometryControllerBindingIds = new Set(geometryControllers
      .filter((candidate) => !conditionalBranchSelections.has(candidate.controllerId))
      .map((candidate) => candidate.sourceEndpointId.slice("binding:".length)));
    const activePrerequisitesByVersionId = new Map<string, NonNullable<TypedDependencyGraph>["edges"]>();
    const dependencyScheduledVersionIds = new Set<string>();
    for (const version of versions) {
      if (!isDocumentDependencyScheduledVersion(version) || !options.typedDependencyGraph) continue;
      const prerequisites = (options.typedDependencyGraph.directByEndpointId.get(`binding:${version.bindingId}`) ?? [])
        .filter(graphEdgeIsActive);
      activePrerequisitesByVersionId.set(version.id, prerequisites);
      const hasGeometryPrerequisite = prerequisites.some((edge) => edge.to.kind === "element" || edge.to.kind === "geometry-value" ||
        edge.to.kind === "geometry-stage" || edge.to.kind === "module-occurrence");
      const hasForwardBindingPrerequisite = prerequisites.some((edge) => {
        if (edge.to.kind !== "binding") return false;
        const targetVersionId = options.bindingVersions?.versionIdsByBindingId.get(edge.to.id)?.at(-1);
        const targetVersion = targetVersionId ? options.bindingVersions?.versionsById.get(targetVersionId) : undefined;
        return targetVersion !== undefined && targetVersion.sourceOrder > version.sourceOrder;
      });
      // Geometry can advance the source cursor past a document branch before
      // its condition runs. Even a literal local must wait for that decision.
      if ((version.control.kind === "conditionalBranch" || hasGeometryPrerequisite ||
        hasForwardBindingPrerequisite || geometryControllerBindingIds.has(version.bindingId)||
        moduleDemand?.sparseBindingIds.has(version.bindingId)) &&
        typedDependencyEndpointRankById.has(`binding:${version.bindingId}`)) {
        dependencyScheduledVersionIds.add(version.id);
      }
      for (const edge of prerequisites) {
        if (edge.to.kind !== "binding") continue;
        const targetVersionId = options.bindingVersions?.versionIdsByBindingId.get(edge.to.id)?.at(-1);
        const targetVersion = targetVersionId ? options.bindingVersions?.versionsById.get(targetVersionId) : undefined;
        const isForwardBindingPrerequisite = targetVersion !== undefined && targetVersion.sourceOrder > version.sourceOrder;
        if (isForwardBindingPrerequisite && targetVersion && isDocumentDependencyScheduledVersion(targetVersion) &&
          typedDependencyEndpointRankById.has(typedDependencyEndpointId(edge.to))) {
          dependencyScheduledVersionIds.add(targetVersion.id);
        }
      }
    }
    // Geometry inputs and recipes can become ready before the next authored
    // scalar event. Schedule their immutable prerequisites from active edges.
    earlyNumericDependencyVersionIds = new Set<string>();
    const numericInputs = (options.typedDependencyGraph?.edges ?? []).flatMap(edge => {
      if (edge.to.kind !== "binding" || !graphEdgeIsActive(edge)) return [];
      if (edge.from.kind === "transformation-recipe") {
        return [{ bindingId: edge.to.id, sourceOrder: Number.NEGATIVE_INFINITY }];
      }
      if (edge.from.kind !== "element" && edge.from.kind !== "geometry-value") return [];
      const geometryValue = edge.from.kind === "geometry-value"
        ? geometryValueProgram[geometryValueIndexByEndpointId.get(typedDependencyEndpointId(edge.from)) ?? -1]
        : undefined;
      const sourceOrder = geometryValue
        ? geometryValue.sourceExecutionPosition ?? geometryValue.executionPosition
        : options.scalarExecutionPositionByElementId?.get(edge.from.id) ?? options.statementInfoByElementId?.get(edge.from.id)?.statementIndex;
      return sourceOrder === undefined ? [] : [{ bindingId: edge.to.id, sourceOrder }];
    });
    for (const input of numericInputs) {
      const pending = [input.bindingId];
      const closure = new Set<string>();
      let needsEarlierRelease = false;
      while (pending.length) {
        const bindingId = pending.pop()!;
        const versionId = options.bindingVersions?.versionIdsByBindingId.get(bindingId)?.at(-1);
        const version = versionId ? options.bindingVersions?.versionsById.get(versionId) : undefined;
        if (!version || !isDocumentDependencyScheduledVersion(version) || closure.has(version.id)) continue;
        closure.add(version.id);
        // A constructor's reflected argument may share the authored
        // position with the geometry value consuming it. The exact graph
        // edge still requires the scalar receipt before geometry release.
        needsEarlierRelease ||= version.sourceOrder >= input.sourceOrder;
        for (const edge of activePrerequisitesByVersionId.get(version.id) ?? []) {
          if (edge.to.kind === "binding") pending.push(edge.to.id);
        }
      }
      // Keep the whole prerequisite closure together, including earlier
      // parameters: source progression may not have reached them on entry.
      if (needsEarlierRelease) for (const versionId of closure) {
        earlyNumericDependencyVersionIds.add(versionId);
        dependencyScheduledVersionIds.add(versionId);
      }
    }
    // A scalar consumer also has to join the dependency schedule when one of
    // its binding prerequisites is pending there. Iterate to a fixed point so
    // this propagation is independent of authored version order and transitive
    // through any number of scalar bindings.
    let propagated = true;
    while (propagated) {
      propagated = false;
      for (const version of versions) {
        if (!isDocumentDependencyScheduledVersion(version) || dependencyScheduledVersionIds.has(version.id) ||
          !typedDependencyEndpointRankById.has(`binding:${version.bindingId}`)) continue;
        const hasScheduledBindingPrerequisite = (activePrerequisitesByVersionId.get(version.id) ?? []).some((edge) => {
          if (edge.to.kind !== "binding") return false;
          const targetVersionId = options.bindingVersions?.versionIdsByBindingId.get(edge.to.id)?.at(-1);
          const targetVersion = targetVersionId ? options.bindingVersions?.versionsById.get(targetVersionId) : undefined;
          return targetVersion && isDocumentDependencyScheduledVersion(targetVersion) && dependencyScheduledVersionIds.has(targetVersion.id);
        });
        if (hasScheduledBindingPrerequisite) {
          dependencyScheduledVersionIds.add(version.id);
          propagated = true;
        }
      }
    }
    for (const version of versions) {
      if (!isDocumentDependencyScheduledVersion(version) || !dependencyScheduledVersionIds.has(version.id)) continue;
      const rank = typedDependencyEndpointRankById.get(`binding:${version.bindingId}`);
      if (rank === undefined) continue;
      executionPositions.set(version.id, rank);
      const scheduledPrerequisites = (activePrerequisitesByVersionId.get(version.id) ?? []).flatMap((edge) => {
        const isGeometryPrerequisite = edge.to.kind === "element" || edge.to.kind === "geometry-value" ||
          edge.to.kind === "geometry-stage" || edge.to.kind === "module-occurrence";
        if (isGeometryPrerequisite) return [typedDependencyEndpointId(edge.to)];
        if (edge.to.kind !== "binding") return [];
        const targetVersionId = options.bindingVersions?.versionIdsByBindingId.get(edge.to.id)?.at(-1);
        const targetVersion = targetVersionId ? options.bindingVersions?.versionsById.get(targetVersionId) : undefined;
        const isForwardBindingPrerequisite = targetVersion !== undefined && targetVersion.sourceOrder > version.sourceOrder;
        return isForwardBindingPrerequisite ||
          (targetVersion && isDocumentDependencyScheduledVersion(targetVersion) && dependencyScheduledVersionIds.has(targetVersion.id))
          ? [typedDependencyEndpointId(edge.to)]
          : [];
      });
      if (scheduledPrerequisites.length > 0) {
        dependencyPrerequisiteEndpointIdsByVersionId.set(version.id, scheduledPrerequisites);
      }
    }
    bindingVersionDependencyExecutionPositionById = executionPositions;
    dependencyScheduledPrerequisiteVersionIdsByVersionId = new Map(
      [...dependencyPrerequisiteEndpointIdsByVersionId].flatMap(([versionId, endpointIds]) => {
        const prerequisiteVersionIds = endpointIds.flatMap((endpointId) => {
          const endpoint = graphEndpointById.get(endpointId);
          if (endpoint?.kind !== "binding") return [];
          const prerequisiteVersionId = options.bindingVersions?.versionIdsByBindingId.get(endpoint.id)?.at(-1);
          return prerequisiteVersionId && executionPositions.has(prerequisiteVersionId)
            ? [prerequisiteVersionId]
            : [];
        });
        return prerequisiteVersionIds.length > 0 ? [[versionId, prerequisiteVersionIds] as const] : [];
      })
    );
  };
  const inspectionSelector = isScalarInspectionSelector(options.inspectionSelector) ? options.inspectionSelector : undefined;
  // Scheduling may collapse duplicate raw IDs before the selected attempt
  // counter can see them. Prove one actual owner in the original input.
  const duplicatePropertyOwner = inspectionSelector?.ownerKind === "drawableProperty" &&
    elements.length !== elementsById.size &&
    elements.filter(element => element.id === inspectionSelector.elementId).length !== 1;
  const graphLine = inspectionSelector?.ownerKind === undefined && inspectionSelector?.graphLineCallerId
    ? options.graphLineInspection : undefined;
  const graphCarry = graphLine?.selection.kind === "carryProperty" ? graphLine.selection : undefined;
  let graphCarryRuns = 0;
  let graphCarryRetired = false;
  const legacySelector = inspectionSelector?.ownerKind === "drawableLegacyNumeric" ? inspectionSelector : undefined;
  const textRawSelector = inspectionSelector?.ownerKind === "textRawNumeric" ? inspectionSelector : undefined;
  const textRawRoot = textRawSelector && elementsById.get(textRawSelector.elementId);
  const uniqueTextRawRoot = textRawRoot?.type === "text" && !textRawRoot.parentGroupId &&
    elements.filter(element => element.id === textRawRoot.id).length === 1;
  let textRawAttempts = 0;
  let textRawTerminal: { geometry: ComputedGeometry; span: { start:number;end:number }; value:number; root:number } | undefined;
  const inspection = inspectionSelector && !legacySelector && !textRawSelector ? createScalarInspectionCapture(inspectionSelector, elementsById, undefined,
    inspectionSelector.mode === "ordered" ? (bindingId, consumerOrder, charge) => {
      if (!charge()) return false;
      const value = geometryCarryValues.get(bindingId);
      if (!value || value.kind === "unavailable") return false;
      let matched = false;
      for (const plan of options.bindingVersions?.immutableForGroups?.values() ?? []) {
        if (!charge()) return false;
        for (const carry of plan.geometryCarries ?? []) {
          if (!charge()) return false;
          if (carry.bindingId !== bindingId) continue;
          if (matched || !plan.executionOwner || plan.executionOwner.exitSourceOrder > consumerOrder) return false;
          let ownerCount = 0;
          // Charge the same canonical census in both engines, not the
          // engine-dependent position of a matching map entry.
          for (const owner of options.forGroupMutationOwnerByElementId?.values() ?? []) {
            if (!charge()) return false;
            if (owner.ownerStatementId === plan.ownerStatementId && owner.exitSourceOrder <= consumerOrder) ownerCount++;
          }
          if (ownerCount !== 1) return false;
          matched = true;
        }
      }
      return matched;
    } : undefined, graphLine && {
      elementId: graphLine.elementId,
      argumentSlot: graphLine.selection.kind === "builtinArgument" ? graphLine.selection.slot : undefined,
      carryBindingId: graphCarry?.carryBindingId,
      generated: graphLine.selection.kind === "generatedProperty",
      acceptsFrame: root => inspectionSelector.ownerKind === undefined &&
        graphLine.callerInstanceId === inspectionSelector.graphLineCallerId && graphLine.bindingId === inspectionSelector.bindingId &&
        graphLine.sourceOrder === inspectionSelector.sourceOrder &&
        (!graphCarry || graphCarryRetired && graphCarryRuns === 1 && geometryCarryValues.has(graphCarry.carryBindingId)) &&
        graphLine.acceptsExactFrame(options.moduleMaterialization, root)
    }) : undefined;
  let legacyAttempts = 0;
  let legacyTerminal: { geometry: ComputedGeometry; value: number; span: { start: number; end: number }; coordinate: number } | undefined;
  let publishedDrawableInspection: ScalarEvaluation | undefined;
  const generatedRequest = options.generatedLegacyRangeInspection;
  const generatedTarget = generatedRequest?.target;
  const generatedTemplate = generatedTarget && elementsById.get(generatedTarget.source.elementId);
  const generatedOwner = generatedTarget && elementsById.get(generatedTarget.ownerElementId);
  const generatedOwnerInfo = generatedOwner && options.statementInfoByElementId?.get(generatedOwner.id);
  const generatedTemplateInfo = generatedTemplate && options.statementInfoByElementId?.get(generatedTemplate.id);
  const generatedOrderedOwner = generatedOwner && options.forGroupMutationOwnerByElementId?.get(generatedOwner.id);
  const admittedGenerated = generatedTarget && !inspectionSelector && !options.localLoopInspectionSelector &&
    !options.moduleLoopInspectionBatchSelector && !options.moduleMaterialization &&
    generatedTarget.executionMode === (linearMutationEnabled ? "ordered" : "generic") &&
    (generatedTarget.executionMode === "generic" || generatedOrderedOwner?.ownerStatementId === generatedTarget.ownerStatementId &&
      generatedOrderedOwner.scopeId === generatedTarget.scopeId &&
      (!generatedOrderedOwner.iterationBindingId || generatedOrderedOwner.iterationBindingId === generatedTarget.iterationBindingId)) &&
    options.evaluationLimitIndex === undefined && generatedOwner?.type === "forGroup" &&
    !generatedOwner.parentGroupId && !generatedOwner.iterationSource &&
    generatedTemplate?.type === "freePoint" && generatedTemplate.parentGroupId === generatedOwner.id &&
    generatedOwnerInfo?.enclosing === null && generatedTemplateInfo?.enclosing?.statementIndex === generatedOwnerInfo.statementIndex &&
    generatedOwnerInfo.sourceRevision === generatedTarget.source.sourceRevision &&
    generatedTemplateInfo.sourceRevision === generatedTarget.source.sourceRevision &&
    options.statementIdByStatementIndex?.get(generatedOwnerInfo.statementIndex) === generatedTarget.ownerStatementId &&
    options.statementIdByStatementIndex?.get(generatedTemplateInfo.statementIndex) === generatedTarget.templateStatementId
    ? generatedTarget : undefined;
  const generatedReceipts = admittedGenerated ? new Map<number, GeneratedLegacyRangeRow & { geometry: ComputedGeometry }>() : undefined;
  let generatedReceiptBytes = 0;
  let generatedReceiptTruncated = false;
  let generatedWorkRemaining = 20_000;
  const generatedEncoder = admittedGenerated ? new TextEncoder() : undefined;
  const spendGeneratedInspectionWork = generatedEncoder ? (expression: string) => {
    if (generatedReceiptTruncated) return false;
    // Each recorded token consumes at least one UTF-8 byte; cap the
    // combined selected splice/parser work without replaying tokenization.
    generatedWorkRemaining -= generatedEncoder.encode(expression).length;
    if (generatedWorkRemaining >= 0) return true;
    generatedReceiptTruncated = true;
    return false;
  } : undefined;
  // Ordinary entry points remain the original functions. Only the exact
  // selected drawable temporarily installs the two observation adapters.
  let materializeRuntimeNumeric = materializeNumericBindingElement;
  let evaluateRuntimeDrawable = evaluateElement;
  let generatedFrame: { elementId: string; ordinal: number; binder: number } | undefined;
  let pendingGenerated: (GeneratedLegacyRangeRow & { geometry: ComputedGeometry }) | undefined;
  const retainGeneratedReceipt = (ordinal: number, expectedErrorCount: number | undefined) => {
    if (pendingGenerated?.ordinal === ordinal && errors.length === expectedErrorCount && !generatedReceiptTruncated) {
      const row = generatedLegacyRowForPayload(pendingGenerated);
      generatedReceiptBytes += generatedEncoder!.encode(JSON.stringify(row)).length + 1;
      if (generatedReceiptBytes > 1_048_576) generatedReceiptTruncated = true;
      else generatedReceipts?.set(ordinal, pendingGenerated);
    }
    pendingGenerated = undefined;
  };
  const requestedLocalLoop=options.localLoopInspectionSelector;
  const carryPhaseExcluded=requestedLocalLoop?.carryPhase&&(
    !parseLocalLoopInspectionSelector(requestedLocalLoop)||!!inspectionSelector||
    options.evaluationLimitIndex!==undefined||!!options.moduleMaterialization?.instanceBaseGeometrySnapshots.length||
    !!options.moduleParameterOccurrenceRequests?.length||
    elements.length!==elementsById.size&&elements.filter(element=>element.id===requestedLocalLoop.ownerElementId).length!==1
  );
  const localLoopRequest = (carryPhaseExcluded?undefined:requestedLocalLoop) ??
    (admittedGenerated ? generatedLegacyRangeTerminalSelector(admittedGenerated) : undefined);
  const requestedBatch = !localLoopRequest && !inspectionSelector && options.evaluationLimitIndex === undefined &&
    options.moduleMaterialization && instanceSnapshots.length <= 256
    ? parseModuleLoopInspectionBatchSelector(options.moduleLoopInspectionBatchSelector) : undefined;
  const batchSelector = requestedBatch && options.moduleMaterialization &&
    moduleLoopMaterializationCensus(options.moduleMaterialization, requestedBatch) ? requestedBatch : undefined;
  const batchCapture = batchSelector ? createModuleLoopInspectionBatchCapture(batchSelector) : undefined;
  const generatedBatchMembers = batchSelector?.instances.filter(member => member.ancestor);
  const siblingBatchOuter = generatedBatchMembers?.length === 2 ? generatedBatchMembers[0]?.ancestor?.ownerId : undefined;
  const batchByLoop = batchCapture && batchSelector
    ? new Map(batchSelector.instances.flatMap(member => [
      [member.ownerElementId,member] as const,
      ...(member.ancestor ? [[member.ancestor.ownerId,member] as const] : [])
    ])) : undefined;
  const batchInstanceSnapshots = batchByLoop ? new Map(instanceSnapshots.map(snapshot => [snapshot.instanceId, snapshot])) : undefined;
  const trustedModuleBatchParents = batchSelector && batchInstanceSnapshots?.size === instanceSnapshots.length
    ? new Set<ElementId>() : undefined;
  if (trustedModuleBatchParents && batchSelector && batchInstanceSnapshots) {
    let remainingParents = 20_000;
    for (const selected of batchSelector.instances) {
      const instance = batchInstanceSnapshots.get(selected.moduleInstanceId);
      if (!instance?.instancePath?.length || instance.instancePath.length > 256) continue;
      if (selected.ancestor) {
        const outer = elementsById.get(selected.ancestor.ownerId);
        const parent = elementsById.get(selected.moduleInstanceId);
        if (instance.instancePath.length === 1 && parent?.type === "moduleInstance" &&
            parent.parentGroupId === outer?.id && outer?.type === "forGroup" &&
            outer.parentGroupId == null && outer.iterationSource === undefined) trustedModuleBatchParents.add(instance.instanceId);
        continue;
      }
      remainingParents -= instance.instancePath.length;
      if (remainingParents < 0) {
        trustedModuleBatchParents.clear();
        break;
      }
      let next: ElementId | null | undefined = instance.instanceId;
      let valid = true;
      for (let length = instance.instancePath.length; length > 0; length--) {
        const parent: CadElement | undefined = next ? elementsById.get(next) : undefined;
        const path = next ? batchInstanceSnapshots.get(next)?.instancePath : undefined;
        if (parent?.type !== "moduleInstance" || path?.length !== length ||
            !path.every((segment,index)=>segment === instance.instancePath?.[index])) { valid = false; break; }
        next = parent.parentGroupId;
      }
      if (valid && next == null) trustedModuleBatchParents.add(instance.instanceId);
    }
  }
  const localLoopAncestors = localLoopRequest?.ancestor ? localLoopAncestorIds(localLoopRequest) : undefined;
  let localLoopInvocations = 0;
  let nestedLoop: ReturnType<typeof createNestedNumericLoopInspection>;
  let activeBatchNested: ReturnType<NonNullable<typeof batchCapture>["beginNested"]>;
  let activeSiblingBatch: ReturnType<NonNullable<typeof batchCapture>["beginSiblings"]>;
  let nestedParentInvocations = 0;
  const conditionRequest = localLoopRequest?.selected.kind === "condition" ? localLoopRequest.selected : undefined;
  const reachIndex: Parameters<typeof createLocalLoopExpressionProbe>[3] | undefined =
    localLoopRequest?.selected.kind === "const-expression" ? {} : undefined;
  let conditionFrame: {
    runtimeOwner: string; depth: number; budget: () => { nodes: number; bytes: number } | undefined;
  } | undefined;
  let conditionReceipt: { ordinal: number; result: ReturnType<typeof readDslLocalLoopCondition> | "budget"; nodes: number } | undefined;
  let localLoopInspectionResult: LocalLoopInspectionResult | undefined;
  const transformationInspection = inspectionSelector?.mode === "transformation" ? inspectionSelector : undefined;
  let committedTransformationInspection: {
    value: ScalarEvaluation;
    targets: NonNullable<typeof transformationInspection>["targets"];
    checkpoints: readonly { key: string; geometry: ComputedGeometry }[];
  } | undefined;
  const linearMutationResolver = linearMutationEnabled
    ? createDocumentLinearScalarBindingResolver(
        options.bindingVersions!,
        geometryRuntime,
        options.scalarProgram?.collectionValues,
        options.typedDependencyGraph ? () => bindingVersionDependencyExecutionPositionById : undefined,
        () => earlyNumericDependencyVersionIds,
        inspectionSelector?.ownerKind === undefined && inspectionSelector?.mode === "ordered" ? inspection : undefined
    )
    : undefined;
  let runOrderedGeometryForGroup = linearMutationResolver?.runForGroup;
  const knownConditionalMutationOwnerIds = new Set(
    options.bindingVersions?.versions.flatMap((version) => version.control.ownerChain
      .filter((owner) => owner.kind === "conditionalBranch")
      .map((owner) => owner.ownerStatementId)) ?? []
  );
  const declarationResolver = !linearMutationResolver && options.scalarProgram
    ? createDocumentScalarBindingResolver(options.scalarProgram, geometryRuntime,
        inspectionSelector?.ownerKind === undefined && inspectionSelector?.mode === "ordinary" ? inspection : undefined)
    : undefined;
  const scalarBindingResolver = linearMutationResolver ?? declarationResolver;
  const propertyBindingEntriesByElementId = options.propertyBindingEntries
    ? groupPropertyBindingRuntimeEntriesByElement(options.propertyBindingEntries)
    : undefined;
  const numericBindingEntriesByElementId = options.numericBindingEntries
    ? groupNumericBindingRuntimeEntriesByElement(options.numericBindingEntries)
    : undefined;
  const transformationNumericBindingsByRecipeId = new Map<string, TransformationNumericBindingRuntimeEntry[]>();
  for (const entry of options.transformationNumericBindingEntries ?? []) {
    const bucket = transformationNumericBindingsByRecipeId.get(entry.recipeId);
    if (bucket) bucket.push(entry);
    else transformationNumericBindingsByRecipeId.set(entry.recipeId, [entry]);
  }
  const conditionalGroupConditionsByElementId = options.conditionalGroupConditionsByElementId;
  const textPropertyBindingEntriesByElementId = options.textPropertyBindingEntries
    ? groupPropertyBindingRuntimeEntriesByElement(options.textPropertyBindingEntries)
    : undefined;
  const textTemplateEntriesByElementId = options.textTemplateEntriesByElementId;

  // Direct computation/presentation gates are resolved before any other
  // element input. Property bindings are the only runtime source that can
  // replace a literal gate, so materialize just these two keys first. This
  // keeps a disabled element from evaluating construction parameters while
  // still allowing shared boolean references such as `enabled: @heavy`.
  const gateValueFor = (element: CadElement, key: "enabled" | "visible"): boolean | undefined => {
    const entry = propertyBindingEntriesByElementId?.get(element.id)?.find((candidate) => candidate.parameterKey === key);
    if (!entry || !scalarBindingResolver) return element[key];
    const evaluation = entry.expression
      ? evaluateTypedExpression(entry.expression, { lookupBinding: scalarBindingResolver.resolveBinding })
      : entry.bindingId
        ? scalarBindingResolver.resolveBinding(entry.bindingId)
        : null;
    return evaluation?.status === "ok" && evaluation.value.kind === "boolean"
      ? evaluation.value.value
      : element[key];
  };
  // An ordered binding has meaning only after its owner has executed. Keep
  // visibility out of the early pass; unlike enabled, it cannot gate compute.
  const orderedVisibleEntries = new Map(
    linearMutationEnabled
      ? (options.propertyBindingEntries ?? []).filter(entry => entry.parameterKey === "visible" && !templateDescendantIds.has(entry.elementId))
          .map(entry => [entry.elementId, entry] as const)
      : []
  );
  const boundEnabledEntries = new Map(
    linearMutationEnabled
      ? (options.propertyBindingEntries ?? []).filter(entry => entry.parameterKey === "enabled")
        .map(entry => [entry.elementId, entry] as const)
      : []
  );
  const orderedEnabledEntries = new Map<ElementId, PropertyBindingRuntimeEntry>();
  for (const [id, entry] of boundEnabledEntries) {
    let element = elementsById.get(id);
    if (!element || templateDescendantIds.has(id) || isContainerElement(element) ||
        elementTypesWithoutOwnDrawableGeometry.has(element.type) ||
        element.type === "materializedPoint" || element.type === "materializedLine" ||
        element.type === "materializedPath" || element.type === "splitLine" ||
        element.type === "copyLine" || element.type === "symmetricCopyLine") continue;
    // Only local authored leaves under ordinary, statically gated groups.
    const visited = new Set<ElementId>();
    while (element?.parentGroupId) {
      const parentId = element.parentGroupId;
      const parent = elementsById.get(parentId);
      if (visited.has(parentId) || boundEnabledEntries.has(parentId) || parent?.type !== "group") {
        element = undefined;
        break;
      }
      visited.add(parentId);
      element = parent;
    }
    if (element) orderedEnabledEntries.set(id, entry);
  }
  const orderedEnabledValues = new Map<ElementId, boolean>();
  const orderedVisibilityValues = new Map<ElementId, boolean>();
  const orderedGeneratedVisibility: {
    id: ElementId;
    loopId: ElementId;
    templateId: ElementId;
  }[] = [];

  const gateElements = elements.map((element) => ({
    ...element,
    enabled: (orderedEnabledEntries.has(element.id) ? element.enabled : gateValueFor(element, "enabled")) ??
      (element.activity !== "disabled"),
    visible: (orderedVisibleEntries.has(element.id) ? undefined : gateValueFor(element, "visible")) ??
      (element.visible ?? (orderedEnabledEntries.has(element.id) ? element.activity !== "hidden" : element.activity === "visible"))
  }));
  drawingModifierRuntime = effectiveDrawingModifierRuntimeById(
    gateElements,
    options.drawingModifiers
  );
  activities = effectiveElementActivityByRuntime(drawingModifierRuntime);
  effectiveDrawingModifierResolutions = new Map(
    effectiveDrawingModifierResolutionsByRuntime(drawingModifierRuntime)
  );
  const effectiveDrawingModifierStrokes = new Map(
    effectiveDrawingModifierStrokeByRuntime(drawingModifierRuntime)
  );
  effectiveVisibleIds = new Set(elements
    .filter((element) => evaluatedElementIds.has(element.id) &&
      activityAllowsDrawing(effectiveElementActivity(element, activities).activity) &&
      effectiveDrawingModifierResolutions.get(element.id)?.visible.value !== false)
    .map((element) => element.id));
  baseEffectiveEnabledIds = new Set(elements
    .filter((element) => evaluatedElementIds.has(element.id) &&
      activityAllowsEvaluation(effectiveElementActivity(element, activities).activity))
    .map((element) => element.id));
  disabledByGroupId = new Map<ElementId, ElementId>(
    elements.flatMap((element) => {
      const disabledBy = effectiveElementActivity(element, activities).disabledByElementId;
      const disabledByElement = disabledBy ? elementsById.get(disabledBy) : undefined;
      return disabledBy && disabledByElement && isContainerElement(disabledByElement)
        ? [[element.id, disabledBy] as const]
        : [];
    })
  );
  /**
   * A document binding referenced by a typed text hole requires a scalar
   * program. Iteration frames use their existing occurrence-scoped lookup
   * instead; geometry-only holes do not need a binding lookup at all.
   */
  const resolveScalarBindingForText = scalarBindingResolver
    ? scalarBindingResolver.resolveBinding
    : (bindingId: BindingId) => {
        throw new Error(
          `evaluateElements: a typed text template hole referenced binding "${bindingId}" but no scalarProgram ` +
            "was provided - a typed hole implies a typed declaration, which implies a scalarProgram"
      );
      };

  type BoundGeometryMember = Exclude<GeometryInputTarget, { kind: "collectionIndex" | "geometryValueMap" }>;
  const activeGeometryMembersByBinderId = new Map<BindingId, BoundGeometryMember>();
  const explicitNoneGeometryBinders = new Set<BindingId>();
  const installGeometryBinder = (id: BindingId, member: BoundGeometryMember | undefined, explicitNone: boolean) => {
    if (member) activeGeometryMembersByBinderId.set(id, member);
    else activeGeometryMembersByBinderId.delete(id);
    if (explicitNone) explicitNoneGeometryBinders.add(id);
    else explicitNoneGeometryBinders.delete(id);
  };
  const withGeometryBinder = <T>(
    id: BindingId, member: BoundGeometryMember | undefined, evaluate: () => T, explicitNone = false
  ): T => {
    const previous = activeGeometryMembersByBinderId.get(id);
    const previousNone = explicitNoneGeometryBinders.has(id);
    installGeometryBinder(id, member, explicitNone);
    try {
      return evaluate();
    } finally {
      installGeometryBinder(id, previous, previousNone);
    }
  };
  // Generated forGroup geometry is addressed by its authored template in the
  // typed program. During a body evaluation this map supplies the current
  // occurrence without creating a second geometry-reference model.
  let activeForGroupElementIdMap: ReadonlyMap<ElementId, ElementId> = new Map();
  const unavailableScalarBinding = (): ScalarEvaluation => ({
    status: "error",
    type: { kind: "number" },
    issueCode: "evaluation-binding-unavailable"
  });
  // Keys are the arrays owned by a single generated iteration, never an
  // authored loop id or its numeric value. Results cannot escape that frame.
  const frameBindingLookups = new WeakMap<readonly ForGroupIterationBinding[], (bindingId: BindingId) => ScalarEvaluation>();
  const localRangeFrameObservers = localLoopRequest && localLoopRequest.selected.kind !== "binder"
    ? new WeakMap<readonly ForGroupIterationBinding[], ScalarIterationInspectionObserver>() : undefined;
  const scalarBindingLookupFor = (
    iterationVariables: readonly ForGroupIterationBinding[]
  ): ((bindingId: BindingId) => ScalarEvaluation) => {
    const base: (bindingId: BindingId) => ScalarEvaluation =
      scalarBindingResolver?.resolveBinding ?? (() => unavailableScalarBinding());
    if (iterationVariables.length === 0) return base;
    const cached = frameBindingLookups.get(iterationVariables);
    if (cached) return cached;

    const iterationValue = (binding: ForGroupIterationBinding): ScalarEvaluation =>
      binding.scalarValueOverride ?? { status: "ok", type: { kind: "number" }, value: { kind: "number", value: binding.value } };
    const binders = new Map(iterationVariables.map(binding => [binding.bindingId, iterationValue(binding)]));
    const resolve = declarationResolver?.forIteration?.(new Set(binders.keys()), binders,
      localRangeFrameObservers?.get(iterationVariables)) ?? base;
    const lookup = (bindingId: BindingId): ScalarEvaluation => {
      for (let index = iterationVariables.length - 1; index >= 0; index--) {
        const candidate = iterationVariables[index]!;
        if (candidate.bindingId === bindingId || candidate.id === bindingId ||
            `binding:iteration:${candidate.id.replace(/:iteration$/, "")}` === bindingId ||
            candidate.name === bindingId) return iterationValue(candidate);
      }
      return resolve(bindingId);
    };
    frameBindingLookups.set(iterationVariables, lookup);
    return lookup;
  };
  const resolveGeometryTargetForEvaluation = (
    target: Parameters<typeof resolveDocumentGeometryTarget>[1],
    sourceOrder: number,
    lookupBinding: (bindingId: BindingId) => ScalarEvaluation = scalarBindingLookupFor([]),
    carryValues: ReadonlyMap<BindingId, GeometryBuiltinTargetLookupResult> = geometryCarryValues,
    mode:Parameters<typeof resolveDocumentGeometryTarget>[4]="ordered-read"
  ): ReturnType<typeof resolveDocumentGeometryTarget> => {
    if (target.kind === "geometryCollectionIndex" && mode === "immutable-carry-snapshot") {
      // Match the drawing/immutable geometry input lane: only the selected
      // member is materialized in the current carry frame. The collection
      // selector is point-valued; its producer stage belongs to the member.
      if (!target.index || (target.pointKey !== undefined &&
          (target.pointKey !== "start" && target.pointKey !== "end" || target.geometryType === "point")) ||
          (target.pointKey === undefined && target.geometryType !== "point") || target.stagePath !== undefined ||
          target.statementId !== target.collectionValueId || target.statementIndex !== target.targetSourceOrder ||
          target.targetSourceOrder > sourceOrder) return undefined;
      const selected = geometryInputMaterializer(null, sourceOrder, lookupBinding, carryValues).materialize({
        kind: "collectionIndex", collectionValueId: target.collectionValueId,
        collectionLength: target.collectionLength, targetSourceOrder: target.targetSourceOrder,
        index: target.index, members: [],
        ...(target.pointKey ? { pointKey: target.pointKey } : {})
      });
      if (!selected) return undefined;
      const result = resolveSelectedGeometryValueInput(selected, sourceOrder, lookupBinding, carryValues, mode);
      return result?.kind === "point" ? result : undefined;
    }
    if (target.kind === "geometryCarry") {
      actualReads?.read(`binding:${target.bindingId}`);
      const carried = carryValues.get(target.bindingId);
      if (target.pointKey === undefined || !carried || carried.kind === "unavailable") return carried;
      return resolveDerivedPoint(carried, target.pointKey, runtimeElementsById) ?? undefined;
    }
    if (target.kind === "forGroupOccurrence" && target.index === null && activeForGroupElementIdMap.has(target.templateElementId)) {
      return resolveDocumentGeometryTarget(geometryRuntime, {
        kind: "drawable", statementId: activeForGroupElementIdMap.get(target.templateElementId)!, statementIndex: -1,
        geometryType: target.geometryType,
        ...(target.pointKey ? { pointKey: target.pointKey } : {}),
        ...(target.stagePath ? { stagePath: target.stagePath } : {})
      }, sourceOrder);
    }
    if ((target.kind === undefined || target.kind === "drawable") &&
        activeForGroupElementIdMap.has(target.statementId)) {
      const generatedId = activeForGroupElementIdMap.get(target.statementId)!;
      return resolveDocumentGeometryTarget(geometryRuntime, {
        ...target,
        statementId: generatedId,
        statementIndex: -1
      }, sourceOrder);
    }
    if (target.kind === "geometryValueForBinder") {
      const source = activeGeometryMembersByBinderId.get(target.binderId);
      if (!source) return undefined;
      if (source.kind === "drawable") {
        return resolveDocumentGeometryTarget(geometryRuntime, {
          kind: "drawable",
          statementId: source.elementId,
          statementIndex: -1,
          geometryType: source.geometryType,
          ...((target.pointKey ?? source.pointKey) ? { pointKey:target.pointKey ?? source.pointKey } : {}),
          ...((target.stagePath ?? source.stagePath)?{stagePath:target.stagePath ?? source.stagePath}:{})
        }, sourceOrder);
      }
      if (source.kind === "geometryValue") {
        return resolveDocumentGeometryTarget(geometryRuntime, {
          kind: "geometryValue",
          occurrence: source.occurrence,
          statementId: source.occurrence.sourceStatementId,
          statementIndex: -1,
          geometryType: source.geometryType,
          ...((target.pointKey ?? source.pointKey) ? { pointKey:target.pointKey ?? source.pointKey } : {}),
          ...((target.stagePath ?? source.stagePath)?{stagePath:target.stagePath ?? source.stagePath}:{})
        }, sourceOrder);
      }
      if (source.kind === "coordinate" && typeof source.anchor.x === "number" && typeof source.anchor.y === "number") {
        return { kind: "point" as const, x: source.anchor.x, y: source.anchor.y };
      }
      return undefined;
    }
    return resolveDocumentGeometryTarget(
      geometryRuntime,
      target,
      sourceOrder,
      (expression, occurrenceSourceOrder) => evaluateOccurrenceIndexForEvaluation(expression, occurrenceSourceOrder, lookupBinding),
      mode
    );
  };
  let resolveCarryNext = (
    target:Parameters<typeof resolveGeometryTargetForEvaluation>[0],order:number,
    binding:Parameters<typeof resolveGeometryTargetForEvaluation>[2],snapshot:Parameters<typeof resolveGeometryTargetForEvaluation>[3]
  )=>resolveGeometryTargetForEvaluation(target,order,binding,snapshot,"immutable-carry-snapshot");
  const resolveGeometryCarryPropertyForEvaluation = (
    reference: Parameters<typeof resolveDocumentGeometryProperty>[1]
  ): ScalarEvaluation | null => {
    const bindingId = reference.geometryCarryBindingId;
    if (!bindingId || !reference.type || reference.type.kind !== "number") return null;
    actualReads?.read(`binding:${bindingId}`);
    const target = geometryCarryValues.get(bindingId);
    if (!target || target.kind === "unavailable") {
      return { status: "error", type: reference.type, issueCode: "evaluation-geometry-property-unavailable" };
    }
    const point = target.kind === "point"
      ? target
      : reference.geometryCarryPointKey === "start"
        ? ("start" in target ? target.start : undefined)
        : reference.geometryCarryPointKey === "end"
          ? ("end" in target ? target.end : undefined)
          : undefined;
    const value = point && (reference.property === "x" || reference.property === "y")
      ? point[reference.property]
      : computedReferencePathValue(target, reference.property);
    return typeof value === "number"
      ? { status: "ok", type: reference.type, value: { kind: "number", value } }
      : { status: "error", type: reference.type, issueCode: "evaluation-geometry-property-unavailable" };
  };
  const collectionEndpointForFrame = (lookupBinding: (bindingId: BindingId) => ScalarEvaluation) => {
    const resolve = scalarBindingResolver?.resolveGeometryCollectionEndpoint;
    if (!resolve) return undefined;
    return (target: Parameters<NonNullable<typeof resolve>>[0], index: number, sourceOrder: number) => {
      try { return resolve(target, index, sourceOrder, lookupBinding); }
      catch (error) {
        if (error instanceof GeometryMaterializationDemand) {
          throw new GeometryMaterializationDemand(error.target, error.sourceOrder, error.lookupBinding ?? lookupBinding);
        }
        throw error;
      }
    };
  };
  const collectionLengthForFrame = (lookupBinding: (bindingId: BindingId) => ScalarEvaluation) => {
    const resolve = scalarBindingResolver?.resolveGeometryCollectionLength;
    return resolve ? (id: string, order: number) => resolve(id, order, lookupBinding) : undefined;
  };
  const collectionLengthEvaluationForFrame = (
    id: string, order: number, lookupBinding: (bindingId: BindingId) => ScalarEvaluation,localBindings?:ReadonlyMap<BindingId,ScalarEvaluation>
  ): number | Extract<ScalarEvaluation, { status: "error" }> | undefined => {
    if (!geometryCollectionNodesByValueId.has(id)) {
      return scalarBindingResolver?.resolveCollectionLengthEvaluation?.(id, order,localBindings);
    }
    let issueCode: string | undefined;
    const result = scalarBindingResolver?.resolveGeometryCollectionLength?.(
      id, order, lookupBinding, code => { issueCode = code; });
    return issueCode === undefined ? result : { status: "error", type: { kind: "number" }, issueCode };
  };
  const collectionLookupsForEvaluation = (sourceOrder: number, lookupBinding: (bindingId: BindingId) => ScalarEvaluation = scalarBindingLookupFor([])) => ({
      lookupLoopMember:(node:import("../scalars/expressionEvaluator").ScalarLoopMemberRead,ordinal:number|null)=>resolveLoopMember(node,ordinal,sourceOrder),
      ...(scalarBindingResolver?.resolveGeometryCollectionEndpoint ? {
        lookupGeometryCollectionEndpoint: (target: Extract<import("@nuinuicad/nui-language").ScalarExpressionResolvedGeometryTarget, { kind: "geometryCollectionIndex" }>, index: number) =>
          collectionEndpointForFrame(lookupBinding)!(target, index, sourceOrder)
      } : {}),
      ...(scalarBindingResolver?.resolveOptionalMember ? {
        lookupOptionalMember: (target: import("@nuinuicad/nui-language").ScalarExpressionResolvedOptionalMemberTarget, type: import("@nuinuicad/nui-language").ScalarExpressionType) =>
          scalarBindingResolver.resolveOptionalMember!(target, type, sourceOrder)
      } : {}),
      ...(scalarBindingResolver?.resolveCollectionIndex ? {
        lookupCollectionIndex: (collectionValueId: string, index: number, elementType: import("@nuinuicad/nui-language").ScalarExpressionType, collectionLength: number | null, targetSourceOrder: number,localBindings?:ReadonlyMap<BindingId,ScalarEvaluation>) =>
          scalarBindingResolver.resolveCollectionIndex!(collectionValueId, index, elementType, collectionLength, targetSourceOrder, sourceOrder,localBindings)
      } : {}),
      ...(scalarBindingResolver?.resolveCollectionLength ? {
        lookupCollectionLength: (collectionValueId: string,localBindings?:ReadonlyMap<BindingId,ScalarEvaluation>) => geometryCollectionNodesByValueId.has(collectionValueId)
          ? collectionLengthForFrame(lookupBinding)?.(collectionValueId,sourceOrder)
          : scalarBindingResolver.resolveCollectionLength!(collectionValueId, sourceOrder,localBindings)
      } : {}),
      ...(scalarBindingResolver?.resolveCollectionLengthEvaluation ? {
        lookupCollectionLengthEvaluation: (collectionValueId: string,localBindings?:ReadonlyMap<BindingId,ScalarEvaluation>) => collectionLengthEvaluationForFrame(collectionValueId, sourceOrder, lookupBinding,localBindings)
      } : {})
  });
  const scalarEnvironmentForEvaluation = (
    sourceOrder: number,
    lookupBinding: (bindingId: BindingId) => ScalarEvaluation = scalarBindingLookupFor([])
  ): import("../scalars/expressionEvaluator").ScalarEvaluationEnvironment => ({
    lookupBinding,
    lookupGeometryProperty: reference => resolveGeometryPropertyForEvaluation(reference, sourceOrder, lookupBinding),
    lookupGeometryTarget: target => resolveGeometryTargetForEvaluation(target, sourceOrder, lookupBinding),
    ...collectionLookupsForEvaluation(sourceOrder, lookupBinding)
  });
  const evaluateOccurrenceIndexForEvaluation = (
    expression: TypedScalarExpression,
    sourceOrder: number,
    lookupBinding: (bindingId: BindingId) => ScalarEvaluation = scalarBindingLookupFor([])
  ): ScalarEvaluation =>
    evaluateTypedExpression(expression, scalarEnvironmentForEvaluation(sourceOrder, lookupBinding));
  const resolveGeometryPropertyForEvaluation = (
    reference: Parameters<typeof resolveDocumentGeometryProperty>[1],
    sourceOrder: number,
    lookupBinding: (bindingId: BindingId) => ScalarEvaluation = scalarBindingLookupFor([]),
  ): ScalarEvaluation => {
    if (reference.forGroupInputBindingId !== undefined) {
      return resolveDocumentGeometryProperty(geometryRuntime, reference, sourceOrder, undefined,
        (expression, occurrenceSourceOrder) => evaluateOccurrenceIndexForEvaluation(expression, occurrenceSourceOrder, lookupBinding));
    }
    const carryProperty = resolveGeometryCarryPropertyForEvaluation(reference);
    if (carryProperty) return carryProperty;
    if (reference.elementId && activeForGroupElementIdMap.has(reference.elementId)) {
      reference = { ...reference, elementId: activeForGroupElementIdMap.get(reference.elementId)! };
    }
    if (reference.geometryValueBinderId !== undefined) {
      const source = activeGeometryMembersByBinderId.get(reference.geometryValueBinderId);
      const unavailable = (): ScalarEvaluation => ({
        status: "error", type: reference.type ?? { kind: "number" }, issueCode: "evaluation-geometry-property-unavailable"
      });
      if (!source) return unavailable();
      const rest = { ...reference, geometryValueBinderId: undefined };
      if (source.kind === "drawable") {
        return resolveDocumentGeometryProperty(geometryRuntime, { ...rest, elementId: source.elementId, geometryValueOccurrence: undefined }, sourceOrder, collectionLengthForFrame(lookupBinding), (expression, occurrenceSourceOrder) => evaluateOccurrenceIndexForEvaluation(expression, occurrenceSourceOrder, lookupBinding), undefined, collectionEndpointForFrame(lookupBinding));
      }
      if (source.kind === "geometryValue") {
        return resolveDocumentGeometryProperty(geometryRuntime, { ...rest, elementId: null, geometryValueOccurrence: source.occurrence }, sourceOrder, collectionLengthForFrame(lookupBinding), (expression, occurrenceSourceOrder) => evaluateOccurrenceIndexForEvaluation(expression, occurrenceSourceOrder, lookupBinding), undefined, collectionEndpointForFrame(lookupBinding));
      }
      const referenceType = reference.type;
      if (source.kind === "coordinate" && referenceType?.kind === "number" && (reference.property === "x" || reference.property === "y")) {
        const value = source.anchor[reference.property];
        return typeof value === "number"
          ? { status: "ok" as const, type: referenceType, value: { kind: "number" as const, value } }
          : unavailable();
      }
      return unavailable();
    }
    return resolveDocumentGeometryProperty(geometryRuntime, reference, sourceOrder, collectionLengthForFrame(lookupBinding), (expression, occurrenceSourceOrder) => evaluateOccurrenceIndexForEvaluation(expression, occurrenceSourceOrder, lookupBinding), activeForGroupElementIdMap, collectionEndpointForFrame(lookupBinding));
  };

  const materializeGeometryValueMapTarget = (
    target: Extract<GeometryInputTarget, { kind: "geometryValueMap" }>,
    schedulerSourceOrder?: number,
    skipLinearAdvance = false,
    lookupBinding?: (bindingId: BindingId) => ScalarEvaluation
  ): Extract<GeometryInputTarget, { kind: "geometryValue" }> => {
    const previousFrameLookup = activeGeometryValueBindingLookup;
    activeGeometryValueBindingLookup = withGeometryCollectionMatchBindings(lookupBinding ?? previousFrameLookup ?? geometryValueBindingLookup(), selectedGeometryCollectionBindings(target));
    try {
      const entry: import("@nuinuicad/nui-language").GeometryValueProgramEntry = {
        sourceStatementId: target.occurrence.sourceStatementId,
        sourceStatementIndex: target.executionPosition,
        declaredInterfaceType: target.declaredInterfaceType,
        occurrence: target.occurrence,
        executionPosition: target.executionPosition,
        construction: target.program
      };
      if (target.source.kind === "rangeNumber") {
        const previousLookup = activeGeometryValueBindingLookup;
        const fallback = geometryValueBindingLookup();
        const value = target.source.value;
        activeGeometryValueBindingLookup = id => id === target.binderId
          ? { status: "ok", type: { kind: "number" }, value: { kind: "number", value } }
          : fallback(id);
        try {
          evaluateGeometryValueEntry(entry, schedulerSourceOrder, skipLinearAdvance);
        } finally {
          activeGeometryValueBindingLookup = previousLookup;
        }
      } else {
        if (target.source.kind === "geometryValue") {
          const sourceKey = geometryValueOccurrenceKey(target.source.occurrence);
          const sourceEntry = lazyFrameGeometryValues.get(sourceKey);
          if (sourceEntry && !computedGeometryValues.has(sourceKey)) {
            evaluateGeometryValueEntry(sourceEntry, schedulerSourceOrder, skipLinearAdvance);
          }
        }
        withGeometryBinder(target.binderId, target.source, () => evaluateGeometryValueEntry(entry, schedulerSourceOrder, skipLinearAdvance));
      }
      return {
        kind: "geometryValue",
        occurrence: target.occurrence,
        geometryType: target.geometryType,
        ...(target.pointKey ? { pointKey: target.pointKey } : {})
      };
    } finally { activeGeometryValueBindingLookup = previousFrameLookup; }
  };

  const geometryInputMaterializer = (
    element: CadElement | null,
    sourceOrder: number,
    lookupBinding: (bindingId: BindingId) => ScalarEvaluation,
    carryValues: ReadonlyMap<BindingId, GeometryBuiltinTargetLookupResult> = geometryCarryValues
  ) => {
    const invalid = (_target: GeometryInputTarget, issueCode: string) => {
      if (element) errors.push(geometryError(
        element,
        `${element.name} の geometry collection index を評価できません。(${issueCode})`
      ));
    };
    const scalarEnvironmentFor = (evaluationSourceOrder: number) => ({
      lookupBinding,
      lookupLoopMember:(node:import("../scalars/expressionEvaluator").ScalarLoopMemberRead,ordinal:number|null)=>resolveLoopMember(node,ordinal,evaluationSourceOrder),
      lookupGeometryProperty: (reference: Parameters<typeof resolveDocumentGeometryProperty>[1]) => resolveGeometryPropertyForEvaluation(reference, evaluationSourceOrder, lookupBinding),
      lookupGeometryTarget: (target: Parameters<typeof resolveDocumentGeometryTarget>[1]) => resolveGeometryTargetForEvaluation(target, evaluationSourceOrder, lookupBinding),
      ...(scalarBindingResolver?.resolveCollectionIndex ? {
        lookupCollectionIndex: (collectionValueId: string, index: number, elementType: import("@nuinuicad/nui-language").ScalarExpressionType, collectionLength: number | null, targetSourceOrder: number,localBindings?:ReadonlyMap<BindingId,ScalarEvaluation>) =>
          scalarBindingResolver.resolveCollectionIndex!(collectionValueId, index, elementType, collectionLength, targetSourceOrder, evaluationSourceOrder,localBindings)
      } : {}),
      ...(scalarBindingResolver?.resolveCollectionLength ? {
        lookupCollectionLength: (collectionValueId: string,localBindings?:ReadonlyMap<BindingId,ScalarEvaluation>) => scalarBindingResolver.resolveCollectionLength!(collectionValueId, evaluationSourceOrder,localBindings)
      } : {}),
      ...(scalarBindingResolver?.resolveCollectionLengthEvaluation ? {
        lookupCollectionLengthEvaluation: (collectionValueId: string,localBindings?:ReadonlyMap<BindingId,ScalarEvaluation>) =>
          scalarBindingResolver.resolveCollectionLengthEvaluation!(collectionValueId, evaluationSourceOrder,localBindings)
      } : {}),
      ...(scalarBindingResolver?.resolveOptionalMember ? {
        lookupOptionalMember: (target: import("@nuinuicad/nui-language").ScalarExpressionResolvedOptionalMemberTarget, type: import("@nuinuicad/nui-language").ScalarExpressionType) =>
          scalarBindingResolver.resolveOptionalMember!(target, type, evaluationSourceOrder)
      } : {})
    });
    let collectionRangeIssue: string | undefined;
    const materializeCollectionNode = (
      node: import("../types/geometry").GeometryInputCollectionNode,
      seen: ReadonlySet<string> = new Set()
    ): GeometryInputTarget[] | null => {
      if (node.kind === "none") return null;
      if (node.kind === "leaf") {
        // Whole-collection consumers request every member.
        const targets = node.targets.map(target => materialize(target));
        return targets.some((target) => target === null) ? null : targets as GeometryInputTarget[];
      }
      if (node.kind === "carryReference") {
        if (seen.has(node.collectionValueId)) return null;
        const sourceNode = geometryCollectionNodesByValueId.get(node.collectionValueId);
        return sourceNode
          ? materializeCollectionNode(sourceNode, new Set([...seen, node.collectionValueId]))
          : null;
      }
      {
        const collectionResolvers = {
          resolveSourceCollectionNode: (valueId: string) => geometryCollectionNodesByValueId.get(valueId),
          materializeGeometryValueMap: (target: Extract<GeometryInputTarget, { kind: "geometryValueMap" }>) => {
            const mapped = materializeGeometryValueMapTarget(target, sourceOrder, true, lookupBinding);
            return computedGeometryValues.has(geometryValueOccurrenceKey(mapped.occurrence)) ? mapped : undefined;
          }
        };
        const length = geometryCollectionLengthForNode(
          node, scalarEnvironmentFor, collectionResolvers.resolveSourceCollectionNode, undefined,
          issueCode => { collectionRangeIssue = issueCode; }
        );
        if (length === undefined || !Number.isInteger(length) || length < 0) return null;
        const members: GeometryInputTarget[] = [];
        for (let index = 0; index < length; index += 1) {
          const target = resolveGeometryCollectionMemberForNode(node, index, scalarEnvironmentFor, collectionResolvers);
          if (!target) return null;
          const mapped = target.kind === "geometryValueMap"
            ? collectionResolvers.materializeGeometryValueMap(target)
            : materialize(target);
          if (!mapped) return null;
          members.push(mapped);
        }
        return members;
      }
    };
    const materialize = (target: GeometryInputTarget, parameterKey?: string): GeometryInputTarget | null => {
      if (target.kind === "capturedUnavailable") {
        invalid(target, target.issueCode);
        return null;
      }
      if (target.kind === "drawable") {
        const elementId = activeForGroupElementIdMap.get(target.elementId) ?? target.elementId;
        actualReads?.stage(elementId, target.stagePath);
        return { ...target, elementId };
      }
      if (target.kind === "geometryValue" && target.occurrence.mappedMemberIndex === undefined) {
        const key = geometryValueOccurrenceKey(target.occurrence);
        const entry = lazyFrameGeometryValues.get(key);
        if (!entry) actualReads?.read(`geometry-value:${key}`);
        if (entry) {
          // A loop-local value is a frame template. Materialize it at the
          // consuming statement with that iteration's binding snapshot.
          computedGeometryValues.delete(key);
          const previousLookup = activeGeometryValueBindingLookup;
          activeGeometryValueBindingLookup = withGeometryCollectionMatchBindings(lookupBinding, selectedGeometryCollectionBindings(target));
          try { evaluateGeometryValueEntry(entry, sourceOrder, true); }
          finally { activeGeometryValueBindingLookup = previousLookup; }
        }
        return target;
      }
      if (target.kind === "geometryCarry") {
        actualReads?.read(`binding:${target.bindingId}`);
        const resolved = carryValues.get(target.bindingId);
        if (!resolved || resolved.kind === "unavailable") {
          if (parameterKey === "source" && element && (element.type === "materializedPoint" || element.type === "materializedLine" || element.type === "materializedPath")) {
            errors.push(geometryError(element, `${element.name} の source geometry が利用できません。依存先を確認してください。`));
            return null;
          }
          invalid(target, "evaluation-geometry-property-unavailable");
          return null;
        }
        if (resolved.kind === "point") {
          if (element?.type === "materializedPoint" && parameterKey === "source") {
            const syntheticElementId = `geometry-carry:${target.bindingId}`;
            computedGeometry.set(syntheticElementId, {
              ...resolved,
              elementId: syntheticElementId,
              name: `Geometry carry ${target.bindingId}`
            });
            return { kind: "drawable", elementId: syntheticElementId, geometryType: "point" };
          }
          return { kind: "coordinate", anchor: { mode: "coordinate", x: resolved.x, y: resolved.y } };
        }
        const syntheticElementId = `geometry-carry:${target.bindingId}`;
        // A carry may contain either a drawable geometry or an immutable
        // geometry value. The runtime target map is intentionally keyed by
        // the same synthetic id for both; downstream geometry consumers read
        // the shared line/path shape, while point carries use coordinates.
        // `resolved` is already the carry's selected geometry snapshot, so
        // its source stage must not be re-applied to this synthetic identity.
        computedGeometry.set(syntheticElementId, resolved as unknown as ComputedGeometry);
        return { kind: "drawable", elementId: syntheticElementId, geometryType: target.geometryType, ...(target.pointKey ? { pointKey: target.pointKey } : {}) };
      }
      if (target.kind === "geometryValueMap") {
        return materializeGeometryValueMapTarget(target, sourceOrder, true, lookupBinding);
      }
      if (target.kind === "collectionValue") {
        collectionRangeIssue = undefined;
        const selected = materializeCollectionNode(target.value);
        if (!selected && collectionRangeIssue) invalid(target, collectionRangeIssue);
        if (!selected || selected.some((candidate) => candidate.kind === "collectionIndex" || candidate.kind === "collectionValue")) return null;
        return {
          kind: "collectionValue",
          collectionValueId: target.collectionValueId,
          targetSourceOrder: target.targetSourceOrder,
          value: {
            kind: "leaf",
            targets: selected as Exclude<GeometryInputTarget, { kind: "collectionIndex" | "collectionValue" }>[]
          }
        };
      }
      if (target.kind === "forGroupOccurrence") {
        const requiresDependencyProof=target.targetSourceOrder>=sourceOrder;
        if (requiresDependencyProof&&!generatedReadAvailability?.mayRead(target.templateElementId,target.stagePath)) {
          invalid(target, "evaluation-collection-index-unavailable");
          return null;
        }
        const readsIterationLine = element?.type === "materializedLine" && parameterKey === "source" &&
          (target.geometryType === "line" || target.geometryType === "path") &&
          target.pointKey === undefined && target.index === null;
        let elementId = readsIterationLine&&!requiresDependencyProof ? activeForGroupElementIdMap.get(target.templateElementId) : undefined;
        if (elementId !== undefined) {
          // The active frame is authoritative even when its drawable failed.
          if (!computedGeometry.has(elementId)) {
            invalid(target, "evaluation-collection-index-unavailable");
            return null;
          }
        } else {
          const roster = generatedOrdinalRoster(target.templateElementId,forGroupGeneratedRows,elementsById,activeForGroupElementIdMap);
          if(!roster){invalid(target,"evaluation-collection-index-unavailable");return null;}
          const {rows}=roster;
          const index = target.index
            ? evaluateTypedExpression(target.index, scalarEnvironmentFor(sourceOrder))
            : null;
          if (index && index.status === "error") {
            invalid(target, index.issueCode);
            return null;
          }
          const ordinal = index
            ? index.value.kind === "number" && Number.isFinite(index.value.value) && Number.isInteger(index.value.value) && index.value.value >= 0
              ? index.value.value
              : null
            : hasUniqueGeneratedOrdinal(roster,target.templateElementId,forGroupExpectedOccurrenceCountByTemplateId,scopedGeneratedExpectedCounts) ? 0 : null;
          if (ordinal === null || ordinal >= rows.length) {
            invalid(target, target.index ? "evaluation-collection-index-invalid" : "evaluation-collection-index-unavailable");
            return null;
          }
          const row=rows[ordinal]!;
          if(requiresDependencyProof&&(!computedGeometry.has(row.generatedElementId)||!generatedReadAvailability?.allowsRow(target.templateElementId,target.stagePath,row,ordinal))){
            invalid(target,"evaluation-collection-index-unavailable");return null;
          }
          elementId = row.generatedElementId;
        }
        actualReads?.stage(elementId, target.stagePath);
        return {
          kind: "drawable",
          elementId,
          geometryType: target.geometryType,
          ...(target.pointKey ? { pointKey: target.pointKey } : {}),
          ...(target.stagePath ? { stagePath: target.stagePath } : {})
        };
      }
      if (target.kind !== "collectionIndex") return target;
      const evaluation = evaluateTypedExpression(target.index, scalarEnvironmentFor(sourceOrder));
      if (evaluation.status === "error") {
        invalid(target, evaluation.issueCode);
        return null;
      }
      const index = evaluation.value.kind === "number" ? evaluation.value.value : Number.NaN;
      if (!Number.isFinite(index) || !Number.isInteger(index) || index < 0 ||
        (target.collectionLength !== null && index >= target.collectionLength)) {
        invalid(target, "evaluation-collection-index-invalid");
        return null;
      }
      actualReads?.read(`binding:${target.collectionValueId}`);
      const collectionNode = target.value ?? (target.members.length === 0
        ? geometryCollectionNodesByValueId.get(target.collectionValueId)
        : undefined);
      if (collectionNode) {
        let rangeSourceIssue: string | undefined;
        const collectionResolvers = {
          onRangeSourceError: (issueCode: string) => { rangeSourceIssue = issueCode; },
          resolveSourceCollectionNode: (valueId: string) => geometryCollectionNodesByValueId.get(valueId),
          materializeGeometryValueMap: (mapTarget: Extract<GeometryInputTarget, { kind: "geometryValueMap" }>) => {
            // Selection remains valid when this mapped occurrence records a
            // construction error; geometryValueErrors owns that failure.
            return materializeGeometryValueMapTarget(mapTarget, sourceOrder, true, lookupBinding);
          }
        };
        const selected = resolveGeometryCollectionMemberForNode(
          collectionNode,
          index,
          scalarEnvironmentFor,
          collectionResolvers
        );
        if (!selected) {
          invalid(target, rangeSourceIssue ?? "evaluation-collection-index-invalid");
          return null;
        }
        const mapped = selected.kind === "geometryValueMap"
          ? collectionResolvers.materializeGeometryValueMap(selected)
          : materialize(selected, parameterKey);
        const projected=mapped&&selectedCollectionPointTarget(mapped,target);
        if(mapped&&!projected)invalid(target,"evaluation-geometry-property-unavailable");
        return projected;
      }
      // Explicit members can also be lazy; only the selected operand belongs
      // to an indexed consumer, never the rest of the collection.
      const selected = target.members[index];
      if (selected) {
        const mapped=materialize(selected,parameterKey);
        const projected=mapped&&selectedCollectionPointTarget(mapped,target);
        if(mapped&&!projected)invalid(target,"evaluation-geometry-property-unavailable");
        return projected;
      }
      invalid(target, "evaluation-collection-index-invalid");
      return null;
    };

    return { materialize, materializeCollectionNode };
  };

  const materializeGeometryInputTargets = (
    element: CadElement,
    targets: ReadonlyMap<string, GeometryInputTarget | readonly GeometryInputTarget[]>,
    sourceOrder: number,
    lookupBinding: (bindingId: BindingId) => ScalarEvaluation
  ): { element: CadElement; targets: ReadonlyMap<string, GeometryInputTarget | readonly GeometryInputTarget[]> } | null => {
    const materialized = new Map<string, GeometryInputTarget | readonly GeometryInputTarget[]>();
    let materializedElement = element;
    const isTargetList = (value: GeometryInputTarget | readonly GeometryInputTarget[]): value is readonly GeometryInputTarget[] => Array.isArray(value);
    const { materialize, materializeCollectionNode } = geometryInputMaterializer(element, sourceOrder, lookupBinding);
    for (const [parameterKey, target] of targets) {
      if (isTargetList(target)) {
        const selected = target.map((candidate) => materialize(candidate, parameterKey));
        if (selected.some((candidate) => candidate === null)) return null;
        const selectedTargets = selected as GeometryInputTarget[];
        if (element.type === "symmetricCopyLine" && parameterKey === "baseLineIds") {
          // An inline mirrorCopy list may include an ordered path collection.
          // Flatten it at the same consumer boundary as a standalone array.
          const sources: GeometryInputTarget[] = [];
          for (const candidate of selectedTargets) {
            if (candidate.kind === "collectionValue") {
              const members = materializeCollectionNode(candidate.value);
              if (!members) return null;
              sources.push(...members);
            } else sources.push(candidate);
          }
          materialized.set(parameterKey, sources);
          materializedElement = setParameterValue(materializedElement, parameterKey, sources.map(candidate =>
            candidate.kind === "drawable" ? candidate.elementId : ""
          ));
        } else materialized.set(parameterKey, selectedTargets);
        continue;
      }
      const selected = materialize(target, parameterKey);
      if (!selected) return null;
      if (selected.kind === "collectionValue") {
        const members = materializeCollectionNode(selected.value);
        if (!members) return null;
        if (parameterKey === "points") {
          const anchors = members.map((member) => pointAnchorForGeometryInputTarget(member, true));
          if (anchors.every((anchor): anchor is PointAnchor => anchor !== undefined)) {
            materializedElement = setParameterValue(materializedElement, parameterKey, anchors);
          }
        }
        materialized.set(parameterKey, members);
        continue;
      }
      materialized.set(parameterKey, selected);
      // The typed input target is the authority for every materialized
      // point anchor, not only collection-derived or dynamic targets. A
      // graph-lowered drawable endpoint must keep its source identity just
      // like Rust; leaving the placeholder coordinate here loses that owner.
      const anchor = pointAnchorForGeometryInputTarget(selected, isPointAnchorInput(element, parameterKey));
      if (anchor) materializedElement = setParameterValue(materializedElement, parameterKey, anchor);
    }
    return { element: materializedElement, targets: materialized };
  };

  let activeGeometryValueBindingLookup: ((bindingId: BindingId) => ScalarEvaluation) | undefined;
  const geometryValueBindingLookup = () => activeGeometryValueBindingLookup ?? scalarBindingResolver?.resolveBinding ?? (() => unavailableScalarBinding());

  const evaluateGeometryValueScalar = (expression: TypedScalarExpression, sourceOrder: number): number | undefined => {
    const evaluation = evaluateOccurrenceIndexForEvaluation(expression, sourceOrder, geometryValueBindingLookup());
    return evaluation.status === "ok" && evaluation.value.kind === "number" ? evaluation.value.value : undefined;
  };

  const evaluateGeometryValueDirection = (expression: TypedScalarExpression, sourceOrder: number): ArcDirection | undefined => {
    const evaluation = evaluateOccurrenceIndexForEvaluation(expression, sourceOrder, geometryValueBindingLookup());
    if (evaluation.status !== "ok" || evaluation.value.kind !== "choice") return undefined;
    return evaluation.value.value === "clockwise" || evaluation.value.value === "counterclockwise"
      ? evaluation.value.value
      : undefined;
  };

  const evaluateGeometryValueSide = (expression: TypedScalarExpression, sourceOrder: number): "left" | "right" | undefined => {
    const evaluation = evaluateOccurrenceIndexForEvaluation(expression, sourceOrder, geometryValueBindingLookup());
    if (evaluation.status !== "ok" || evaluation.value.kind !== "choice") return undefined;
    return evaluation.value.value === "left" || evaluation.value.value === "right"
      ? evaluation.value.value
      : undefined;
  };

  const evaluateGeometryValueTangentKind = (expression: TypedScalarExpression, sourceOrder: number): "external" | "internal" | undefined => {
    const evaluation = evaluateOccurrenceIndexForEvaluation(expression, sourceOrder, geometryValueBindingLookup());
    if (evaluation.status !== "ok" || evaluation.value.kind !== "choice") return undefined;
    return evaluation.value.value === "external" || evaluation.value.value === "internal"
      ? evaluation.value.value
      : undefined;
  };

  const evaluateGeometryValueCurveSide = (expression: TypedScalarExpression, sourceOrder: number): "convex" | "concave" | undefined => {
    const evaluation = evaluateOccurrenceIndexForEvaluation(expression, sourceOrder, geometryValueBindingLookup());
    if (evaluation.status !== "ok" || evaluation.value.kind !== "choice") return undefined;
    return evaluation.value.value === "convex" || evaluation.value.value === "concave"
      ? evaluation.value.value
      : undefined;
  };

  const evaluateGeometryValueBoolean = (expression: TypedScalarExpression, sourceOrder: number): boolean | undefined => {
    const evaluation = evaluateOccurrenceIndexForEvaluation(expression, sourceOrder, geometryValueBindingLookup());
    return evaluation.status === "ok" && evaluation.value.kind === "boolean" ? evaluation.value.value : undefined;
  };

  const appendGeometryValueError = (
    entry: import("@nuinuicad/nui-language").GeometryValueProgramEntry,
    message: string
  ) => {
    geometryValueErrors.push({
      occurrence: entry.occurrence,
      message
    });
  };

  const identityFreeGeometryValue = (
    geometry: ComputedGeometry | ComputedGeometryValue
  ): ComputedGeometryValue | undefined => {
    switch (geometry.kind) {
      case "point":
        return { kind: "point", x: geometry.x, y: geometry.y };
      case "line":
        return {
          kind: "line",
          start: { x: geometry.start.x, y: geometry.start.y },
          end: { x: geometry.end.x, y: geometry.end.y },
          length: geometry.length,
          startAngleDeg: geometry.startAngleDeg,
          endAngleDeg: geometry.endAngleDeg,
          startTangentAngleDeg: geometry.startTangentAngleDeg,
          endTangentAngleDeg: geometry.endTangentAngleDeg
        };
      case "arcLine":
        return {
          kind: "arcLine",
          center: { x: geometry.center.x, y: geometry.center.y },
          start: { x: geometry.start.x, y: geometry.start.y },
          end: { x: geometry.end.x, y: geometry.end.y },
          radius: geometry.radius,
          startAngleDeg: geometry.startAngleDeg,
          endAngleDeg: geometry.endAngleDeg,
          startTangentAngleDeg: geometry.startTangentAngleDeg,
          endTangentAngleDeg: geometry.endTangentAngleDeg,
          sweepAngleDeg: geometry.sweepAngleDeg,
          length: geometry.length
        };
      case "bezierCurve":
        return {
          kind: "bezierCurve",
          segments: geometry.segments.map((segment) => ({
            start: { x: segment.start.x, y: segment.start.y },
            control1: { x: segment.control1.x, y: segment.control1.y },
            control2: { x: segment.control2.x, y: segment.control2.y },
            end: { x: segment.end.x, y: segment.end.y }
          })),
          length: geometry.length
        };
      case "polyline":
        return {
          kind: "polyline",
          segments: geometry.segments.map((segment) => ({
            start: { x: segment.start.x, y: segment.start.y },
            end: { x: segment.end.x, y: segment.end.y },
            length: segment.length
          })),
          closed: geometry.closed,
          start: { x: geometry.start.x, y: geometry.start.y },
          end: { x: geometry.end.x, y: geometry.end.y },
          length: geometry.length,
          startTangentAngleDeg: geometry.startTangentAngleDeg,
          endTangentAngleDeg: geometry.endTangentAngleDeg
        };
      case "offsetLine":
      case "joinedPath":
        return {
          kind: geometry.kind,
          start: geometry.start ? { x: geometry.start.x, y: geometry.start.y } : null,
          end: geometry.end ? { x: geometry.end.x, y: geometry.end.y } : null,
          segments: geometry.segments.map((segment) => {
            if (segment.kind === "line") {
              return {
                kind: "line" as const,
                start: { x: segment.start.x, y: segment.start.y },
                end: { x: segment.end.x, y: segment.end.y },
                length: segment.length
              };
            }
            if (segment.kind === "bezier") {
              return {
                kind: "bezier" as const,
                start: { x: segment.start.x, y: segment.start.y },
                control1: { x: segment.control1.x, y: segment.control1.y },
                control2: { x: segment.control2.x, y: segment.control2.y },
                end: { x: segment.end.x, y: segment.end.y },
                length: segment.length
              };
            }
            return {
              kind: "arc" as const,
              center: { x: segment.center.x, y: segment.center.y },
              start: { x: segment.start.x, y: segment.start.y },
              end: { x: segment.end.x, y: segment.end.y },
              radius: segment.radius,
              startAngleDeg: segment.startAngleDeg,
              sweepAngleDeg: segment.sweepAngleDeg,
              length: segment.length
            };
          }),
          closed: geometry.closed,
          length: geometry.length,
          startTangentAngleDeg: geometry.startTangentAngleDeg,
          endTangentAngleDeg: geometry.endTangentAngleDeg
        };
      default:
        return undefined;
    }
  };

  const resolveSelectedGeometryValueInput = (
    selectedTarget: GeometryInputTarget,
    sourceOrder: number,
    lookupBinding: (bindingId: BindingId) => ScalarEvaluation,
    carryValues: ReadonlyMap<BindingId, GeometryBuiltinTargetLookupResult> = geometryCarryValues,
    mode: Parameters<typeof resolveDocumentGeometryTarget>[4] = "ordered-read"
  ): GeometryBuiltinTargetLookupResult | undefined => {
    if (selectedTarget.kind === "coordinate") {
      const anchor = selectedTarget.anchor;
      return anchor.mode === "coordinate" && typeof anchor.x === "number" && typeof anchor.y === "number"
        ? { kind: "point", x: anchor.x, y: anchor.y }
        : undefined;
    }
    if (selectedTarget.kind === "geometryValue") {
      return resolveGeometryTargetForEvaluation({
        kind: "geometryValue",
        occurrence: selectedTarget.occurrence,
        statementId: selectedTarget.occurrence.sourceStatementId,
        statementIndex: sourceOrder,
        geometryType: selectedTarget.geometryType,
        ...(selectedTarget.pointKey ? { pointKey: selectedTarget.pointKey } : {}),
        ...(selectedTarget.stagePath ? { stagePath: selectedTarget.stagePath } : {})
      }, sourceOrder, lookupBinding, carryValues, mode);
    }
    if (selectedTarget.kind === "drawable") {
      return resolveGeometryTargetForEvaluation({
        statementId: selectedTarget.elementId,
        statementIndex: sourceOrder,
        geometryType: selectedTarget.geometryType,
        ...(selectedTarget.pointKey ? { pointKey: selectedTarget.pointKey } : {}),
        ...(selectedTarget.stagePath ? { stagePath: selectedTarget.stagePath } : {})
      }, sourceOrder, lookupBinding, carryValues, mode);
    }
    return undefined;
  };

  const resolveGeometryValueProgramTarget = (
    target: import("@nuinuicad/nui-language").GeometryValueProgramTarget,
    sourceOrder: number,
    lookupBinding: (bindingId: BindingId) => ScalarEvaluation = activeGeometryValueBindingLookup ?? scalarBindingLookupFor([])
  ): GeometryBuiltinTargetLookupResult | undefined => {
    if (target.kind !== "geometryInputTarget") {
      // Construction operands are reached directly, not via a scalar
      // expression. Service the same occurrence demand in the active frame.
      for (;;) {
        try {
          return resolveGeometryTargetForEvaluation(target, sourceOrder, lookupBinding);
        } catch (error) {
          if (!(error instanceof GeometryMaterializationDemand)) throw error;
          geometryRuntime.serviceGeometryDemand(new GeometryMaterializationDemand(error.target, error.sourceOrder, error.lookupBinding ?? lookupBinding));
        }
      }
    }
    const selected = geometryInputMaterializer(null, sourceOrder, lookupBinding).materialize(target.target);
    return selected ? resolveSelectedGeometryValueInput(selected, sourceOrder, lookupBinding) : undefined;
  };

  const resolveGeometryValueCollection = (
    collection: Extract<GeometryInputTarget, { kind: "collectionValue" }>,
    sourceOrder: number
  ) => {
    const lookupBinding = activeGeometryValueBindingLookup ?? scalarBindingLookupFor([]);
    return geometryInputMaterializer(null, sourceOrder, lookupBinding).materializeCollectionNode(collection.value)
      ?.map(target => resolveSelectedGeometryValueInput(target, sourceOrder, lookupBinding));
  };

  const structuralPointForValueTarget = (
    target: import("@nuinuicad/nui-language").GeometryValueProgramTarget,
    sourceOrder: number
  ): StructuralPoint | undefined => {
    const geometry = resolveGeometryValueProgramTarget(target, sourceOrder);
    if (!geometry || geometry.kind === "unavailable") return undefined;
    if (geometry.kind === "point") return { x: geometry.x, y: geometry.y };
    return undefined;
  };

  const geometryValueProgramTargetIdentity = (
    target: import("@nuinuicad/nui-language").GeometryValueProgramTarget,
    sourceOrder: number
  ): string | undefined => {
    if (target.kind !== "geometryInputTarget") {
      return target.kind === "geometryValue"
        ? `geometryValue:${geometryValueOccurrenceKey(target.occurrence)}`
        : `drawable:${target.statementId}`;
    }
    const index = target.target.index.kind === "numberLiteral"
      ? target.target.index.value
      : (() => {
          const evaluation = evaluateOccurrenceIndexForEvaluation(
            target.target.index,
            sourceOrder,
            activeGeometryValueBindingLookup ?? scalarBindingLookupFor([])
          );
          return evaluation.status === "ok" && evaluation.value.kind === "number"
            ? evaluation.value.value
            : undefined;
        })();
    if (index === undefined || !Number.isInteger(index) || index < 0) return undefined;
    const selected = target.target.members[index];
    if (!selected) return undefined;
    if (selected.kind === "drawable") return `drawable:${selected.elementId}`;
    if (selected.kind === "geometryValue" || selected.kind === "geometryValueMap") {
      return `geometryValue:${geometryValueOccurrenceKey(selected.occurrence)}`;
    }
    return undefined;
  };

  const structuralPointForProgramPoint = (
    point: import("@nuinuicad/nui-language").GeometryValueProgramPoint,
    sourceOrder: number
  ): StructuralPoint | undefined => {
    if (point.kind === "coordinate") {
      const x = evaluateGeometryValueScalar(point.x, sourceOrder);
      const y = evaluateGeometryValueScalar(point.y, sourceOrder);
      return x === undefined || y === undefined ? undefined : coordinateGeometryKernel(x, y);
    }
    return structuralPointForValueTarget(point.target, sourceOrder);
  };

  const inactiveGeometryValueInstancePaths:(readonly string[])[]=instanceSnapshots.flatMap(snapshot=>
    !moduleInstanceIdsWithinEvaluationLimit.has(snapshot.instanceId)&&snapshot.instancePath?.length?[snapshot.instancePath]:[]);
  const inactiveGeometryValueOccurrence=(occurrence:import("@nuinuicad/nui-language").GeometryValueOccurrence)=>inactiveGeometryValueInstancePaths.some(path=>
    path.length>0&&occurrence.instancePath.length>=path.length&&path.every((part,index)=>occurrence.instancePath[index]===part));
  const withGeometryValueMatchArm = <T>(
    node: Extract<GeometryValueProgramNode,{kind:"match"}>, sourceOrder:number,
    run:(arm:typeof node.arms[number])=>T
  ):T|undefined => {
      const evaluation = evaluateOccurrenceIndexForEvaluation(node.scrutinee, sourceOrder, geometryValueBindingLookup());
      const label = evaluation.status === "ok"
        ? evaluation.type.kind === "optional"
          ? evaluation.value.kind === "none" ? "none" : "some"
          : evaluation.value.kind === "choice" ? evaluation.value.value : undefined
        : undefined;
      const arm = label === undefined ? undefined : node.arms.find((candidate) => candidate.label === label);
      if (!arm) {
        return undefined;
      }
      if (arm.geometryBinderId) {
        const target = node.scrutinee.kind === "optionalMember" &&
          node.scrutinee.target?.kind === "geometryPresence" ? node.scrutinee.target.target : null;
        const member: BoundGeometryMember | undefined = target?.kind === "geometryValue"
          ? { kind: "geometryValue", occurrence: target.occurrence, geometryType: target.geometryType,
              ...(target.pointKey ? { pointKey: target.pointKey } : {}), ...(target.stagePath ? { stagePath: target.stagePath } : {}) }
          : target?.kind === "geometryValueForBinder" ? activeGeometryMembersByBinderId.get(target.binderId)
          : target && (target.kind === undefined || target.kind === "drawable") ? {kind:"drawable",elementId:target.statementId,
              geometryType:target.geometryType,...(target.pointKey?{pointKey:target.pointKey}:{}),...(target.stagePath?{stagePath:target.stagePath}:{})}
          : undefined;
        if (!member || evaluation.status !== "ok" || evaluation.value.kind === "none") {
          return undefined;
        }
        return withGeometryBinder(arm.geometryBinderId, member, () => run(arm));
      }
      const previous = activeGeometryValueBindingLookup;
      if (arm.binderId && evaluation.status === "ok" && evaluation.type.kind === "optional" && evaluation.value.kind !== "none") {
        const requiredType = scalarTypeOfDslValueType(evaluation.type.valueType);
        if (!requiredType) {
          return undefined;
        }
        const fallback = geometryValueBindingLookup();
        const value = evaluation.value;
        activeGeometryValueBindingLookup = id => id === arm.binderId
          ? { status: "ok", type: requiredType, value }
          : fallback(id);
      }
      try {
        return run(arm);
      } finally { activeGeometryValueBindingLookup = previous; }
  };

  // The controller scheduler uses the same lexical match frame as the
  // complete value evaluation, including nested selections.
  const withGeometryValueControllerNode = <T>(
    node:GeometryValueProgramNode,path:readonly string[],sourceOrder:number,
    run:(node:GeometryValueProgramNode)=>T
  ):T|undefined => {
    if(!path.length)return run(node);
    const [head,...tail]=path;
    if(node.kind==="coalesce"&&(head==="left"||head==="right"))
      return withGeometryValueControllerNode(head==="left"?node.left:node.right,tail,sourceOrder,run);
    if(node.kind==="if"&&(head==="then"||head==="else"))
      return withGeometryValueControllerNode(head==="then"?node.thenBranch:node.elseBranch,tail,sourceOrder,run);
    if(node.kind==="match"&&head?.startsWith("match:"))
      return withGeometryValueMatchArm(node,sourceOrder,arm=>
        head===`match:${arm.label}`?withGeometryValueControllerNode(arm.expression,tail,sourceOrder,run):undefined);
    return undefined;
  };
  const evaluateGeometryValueEntry = (...args: Parameters<typeof evaluateValue>): void => {
    const key = geometryValueOccurrenceKey(args[0].occurrence);
    // Lazy loop templates are materialized under the concrete consumer.
    const restoreGeneratedReadConsumer=generatedReadAvailability?.suspend();
    try {
      if (!actualReads || lazyFrameGeometryValues.has(key)) return evaluateValue(...args);
      actualReads.within(`geometry-value:${key}`, () => evaluateValue(...args));
    } finally {restoreGeneratedReadConsumer?.();}
  };
  const evaluateValue = (
    entry: import("@nuinuicad/nui-language").GeometryValueProgramEntry,
    schedulerSourceOrder?: number,
    skipLinearAdvance = false
  ) => {
    if(inactiveGeometryValueOccurrence(entry.occurrence))return;
    const sourceOrder = entry.sourceExecutionPosition ?? entry.executionPosition;
    if (linearMutationResolver && !skipLinearAdvance) {
      const advanceSourceOrder = Math.min(sourceOrder, schedulerSourceOrder ?? sourceOrder);
      const dependencyExecutionPosition = dependencyExecutionPositionForSourceOrder(
        advanceSourceOrder,
        typedDependencyEndpointRankById.get(`geometry-value:${geometryValueOccurrenceKey(entry.occurrence)}`) ?? entry.executionPosition
      );
      const dependencyReadyVersionIds = dependencyReadyVersionIdsForSourceOrder(advanceSourceOrder);
      linearMutationResolver.advanceTo({
        kind: "beforeStatement",
        sourceOrder: advanceSourceOrder,
        dependencyExecutionPosition
      }, dependencyReadyVersionIds, dependencyScheduledPrerequisiteVersionIdsByVersionId);
    }
    const occurrenceKey = geometryValueOccurrenceKey(entry.occurrence);
    computedGeometryValues.delete(occurrenceKey);
    explicitNoneGeometryValues.delete(occurrenceKey);
    if (entry.construction.kind === "none") {
      explicitNoneGeometryValues.set(occurrenceKey, entry.occurrence);
      return;
    }
    if (entry.construction.kind === "coalesce") {
      const { left, right } = entry.construction;
      evaluateGeometryValueEntry({ ...entry, construction: left }, schedulerSourceOrder, skipLinearAdvance);
      if (explicitNoneGeometryValues.has(occurrenceKey)) {
        evaluateGeometryValueEntry({ ...entry, construction: right }, schedulerSourceOrder, skipLinearAdvance);
      }
      return;
    }
    if (entry.construction.kind === "reference") {
      const target = entry.construction.target;
      // A reached lazy reference can materialize as explicit none. Resolve it
      // before checking absence, rather than mistaking that outcome for failure.
      const geometry = resolveGeometryValueProgramTarget(target, sourceOrder);
      const bound = target.kind === "geometryValueForBinder" ? activeGeometryMembersByBinderId.get(target.binderId) : undefined;
      const explicitlyAbsent = target.kind==="loopMemberGeometry"&&geometry?.kind==="unavailable"&&geometry.reason==="explicit-none" ||
        target.kind === "geometryValue" && !target.pointKey &&
        explicitNoneGeometryValues.has(geometryValueOccurrenceKey(target.occurrence)) ||
        target.kind === "geometryValueForBinder" && !target.pointKey && (
          explicitNoneGeometryBinders.has(target.binderId) ||
          bound?.kind === "geometryValue" &&
          explicitNoneGeometryValues.has(geometryValueOccurrenceKey(bound.occurrence)));
      if (explicitlyAbsent) {
        explicitNoneGeometryValues.set(occurrenceKey, entry.occurrence);
        return;
      }
      const value = geometry && geometry.kind !== "unavailable" ? identityFreeGeometryValue(geometry) : undefined;
      if (!value) {
        appendGeometryValueError(entry, "Geometry value reference is unavailable at runtime.");
        return;
      }
      computedGeometryValues.set(geometryValueOccurrenceKey(entry.occurrence), { occurrence: entry.occurrence, value });
      return;
    }
    if (entry.construction.kind === "if") {
      const condition = evaluateGeometryValueBoolean(entry.construction.condition, sourceOrder);
      if (condition === undefined) {
        appendGeometryValueError(entry, "Geometry value if condition is unavailable or not boolean.");
        return;
      }
      evaluateGeometryValueEntry({
        ...entry,
        construction: condition ? entry.construction.thenBranch : entry.construction.elseBranch
      }, schedulerSourceOrder, skipLinearAdvance);
      return;
    }
    if (entry.construction.kind === "match") {
      const result=withGeometryValueMatchArm(entry.construction,sourceOrder,arm=>{
        evaluateGeometryValueEntry({...entry,construction:arm.expression},schedulerSourceOrder,skipLinearAdvance);
        return true;
      });
      if (!result) appendGeometryValueError(entry, "Geometry value match scrutinee or selected binder is unavailable.");
      return;
    }
    let value: ComputedGeometryValue | undefined;
    if (entry.construction.kind === "coordinate") {
      if (entry.declaredInterfaceType !== "point") {
        appendGeometryValueError(entry, "Geometry value construction is incompatible with its declared interface type.");
        return;
      }
      const x = evaluateGeometryValueScalar(entry.construction.x, sourceOrder);
      const y = evaluateGeometryValueScalar(entry.construction.y, sourceOrder);
      if (x !== undefined && y !== undefined) {
        value = { kind: "point", ...coordinateGeometryKernel(x, y) };
      }
    } else if (entry.construction.kind === "offsetPoint") {
      if (entry.declaredInterfaceType !== "point") {
        appendGeometryValueError(entry, "Geometry value construction is incompatible with its declared interface type.");
        return;
      }
      const from = structuralPointForProgramPoint(entry.construction.from, sourceOrder);
      const dx = evaluateGeometryValueScalar(entry.construction.dx, sourceOrder);
      const dy = evaluateGeometryValueScalar(entry.construction.dy, sourceOrder);
      if (from && dx !== undefined && dy !== undefined) {
        value = { kind: "point", ...offsetPointGeometryKernel(from, dx, dy) };
      }
    } else if (entry.construction.kind === "polarPoint") {
      if (entry.declaredInterfaceType !== "point") {
        appendGeometryValueError(entry, "Geometry value construction is incompatible with its declared interface type.");
        return;
      }
      const from = structuralPointForProgramPoint(entry.construction.from, sourceOrder);
      const angleDeg = evaluateGeometryValueScalar(entry.construction.angleDeg, sourceOrder);
      const distance = evaluateGeometryValueScalar(entry.construction.distance, sourceOrder);
      if (from && angleDeg !== undefined && distance !== undefined) {
        value = { kind: "point", ...polarPointGeometryKernel(from, angleDeg, distance) };
      }
    } else if (entry.construction.kind === "between") {
      if (entry.declaredInterfaceType !== "point") {
        appendGeometryValueError(entry, "Geometry value construction is incompatible with its declared interface type.");
        return;
      }
      const start = structuralPointForProgramPoint(entry.construction.start, sourceOrder);
      const end = structuralPointForProgramPoint(entry.construction.end, sourceOrder);
      const placementValue = evaluateGeometryValueScalar(entry.construction.placement.value, sourceOrder);
      if (start && end && placementValue !== undefined) {
        const point = divisionPointGeometryKernel(start, end, {
          kind: entry.construction.placement.kind,
          value: placementValue
        });
        if (!point) {
          appendGeometryValueError(entry, "between construction cannot determine a distance direction because its endpoints coincide.");
          return;
        }
        value = { kind: "point", ...point };
      }
    } else if (entry.construction.kind === "onLine") {
      if (entry.declaredInterfaceType !== "point") {
        appendGeometryValueError(entry, "Geometry value construction is incompatible with its declared interface type.");
        return;
      }
      const geometry = resolveGeometryValueProgramTarget(entry.construction.line.target, sourceOrder);
      const line = geometry && geometry.kind !== "unavailable" && isLineLikeGeometryInput(geometry) ? geometry : undefined;
      const placementValue = evaluateGeometryValueScalar(entry.construction.placement.value, sourceOrder);
      if (!line || placementValue === undefined) {
        appendGeometryValueError(entry, "onLine construction cannot determine a point from the referenced line. Specify a usable line-like geometry.");
        return;
      }
      const distanceFromEndpoint = entry.construction.placement.kind === "distance"
        ? placementValue
        : line.length * placementValue;
      const point = pointAtDistanceFromEndpoint(line, entry.construction.endpointKey, distanceFromEndpoint);
      if (!point) {
        appendGeometryValueError(entry, "onLine construction cannot determine a point from the referenced line. Specify a usable line-like geometry.");
        return;
      }
      value = { kind: "point", ...point };
    } else if (entry.construction.kind === "intersection") {
      if (entry.declaredInterfaceType !== "point") {
        appendGeometryValueError(entry, "Geometry value construction is incompatible with its declared interface type.");
        return;
      }
      const line1Target = entry.construction.line1.target;
      const line2Target = entry.construction.line2.target;
      const line1Identity = geometryValueProgramTargetIdentity(line1Target, sourceOrder);
      const line2Identity = geometryValueProgramTargetIdentity(line2Target, sourceOrder);
      const sameSource = line1Identity !== undefined && line1Identity === line2Identity;
      if (sameSource) {
        appendGeometryValueError(entry, "intersection geometry value cannot intersect the same source geometry twice.");
        return;
      }
      const geometry1 = resolveGeometryValueProgramTarget(line1Target, sourceOrder);
      const geometry2 = resolveGeometryValueProgramTarget(line2Target, sourceOrder);
      const line1 = geometry1 && geometry1.kind !== "unavailable" && isLineLikeGeometryInput(geometry1) ? geometry1 : undefined;
      const line2 = geometry2 && geometry2.kind !== "unavailable" && isLineLikeGeometryInput(geometry2) ? geometry2 : undefined;
      if (!line1 || !line2) {
        appendGeometryValueError(entry, "intersection geometry value inputs are unavailable or invalid.");
        return;
      }
      const intersectionIndex = evaluateGeometryValueScalar(entry.construction.index, sourceOrder);
      if (intersectionIndex === undefined || !Number.isFinite(intersectionIndex) || !Number.isInteger(intersectionIndex) || intersectionIndex < 0) {
        appendGeometryValueError(entry, "intersection geometry value index must be a finite non-negative integer.");
        return;
      }
      const useExtensions = evaluateGeometryValueBoolean(entry.construction.extensions, sourceOrder);
      if (useExtensions === undefined) {
        appendGeometryValueError(entry, "intersection geometry value extensions must be boolean.");
        return;
      }
      const result = findLineIntersections(line1, line2, { useExtensions });
      if (result.error) {
        appendGeometryValueError(entry, result.error);
        return;
      }
      const intersection = result.intersections[intersectionIndex];
      if (!intersection) {
        appendGeometryValueError(
          entry,
          result.intersections.length === 0
            ? "intersection geometry value could not find an intersection between the referenced geometry inputs. Check line1, line2, or extensions."
            : `intersection geometry value index ${intersectionIndex} is unavailable. There are ${result.intersections.length} intersections.`
        );
        return;
      }
      value = { kind: "point", x: intersection.x, y: intersection.y };
    } else if (entry.construction.kind === "commonTangent") {
      if (entry.declaredInterfaceType !== "line" && entry.declaredInterfaceType !== "path") {
        appendGeometryValueError(entry, "Geometry value construction is incompatible with its declared interface type.");
        return;
      }
      const firstGeometry = resolveGeometryValueProgramTarget(entry.construction.first.target, sourceOrder);
      const secondGeometry = resolveGeometryValueProgramTarget(entry.construction.second.target, sourceOrder);
      const firstArc = firstGeometry && firstGeometry.kind !== "unavailable" && firstGeometry.kind === "arcLine"
        ? firstGeometry
        : undefined;
      const secondArc = secondGeometry && secondGeometry.kind !== "unavailable" && secondGeometry.kind === "arcLine"
        ? secondGeometry
        : undefined;
      if (!firstArc) appendGeometryValueError(entry, "first に円弧が指定されていません。共通接線には円弧を指定してください。");
      if (!secondArc) appendGeometryValueError(entry, "second に円弧が指定されていません。共通接線には円弧を指定してください。");
      if (!firstArc || !secondArc) return;
      const tangentKind = evaluateGeometryValueTangentKind(entry.construction.tangentKind, sourceOrder);
      if (!tangentKind) {
        appendGeometryValueError(entry, "commonTangent geometry value kind must be external or internal.");
        return;
      }
      const side = evaluateGeometryValueSide(entry.construction.side, sourceOrder);
      if (!side) {
        appendGeometryValueError(entry, "commonTangent geometry value side must be left or right.");
        return;
      }
      const result = commonTangentGeometryKernel(firstArc, secondArc, tangentKind, side);
      if ("errors" in result) {
        for (const message of result.errors) appendGeometryValueError(entry, message);
        return;
      }
      value = result.line;
    } else if (entry.construction.kind === "tangentOffset") {
      if (entry.declaredInterfaceType !== "point") {
        appendGeometryValueError(entry, "Geometry value construction is incompatible with its declared interface type.");
        return;
      }
      const geometry = resolveGeometryValueProgramTarget(entry.construction.line.target, sourceOrder);
      const line = geometry && geometry.kind !== "unavailable" && isLineLikeGeometryInput(geometry) ? geometry : undefined;
      const base = structuralPointForProgramPoint(entry.construction.base, sourceOrder);
      const distance = evaluateGeometryValueScalar(entry.construction.distance, sourceOrder);
      if (!line || !base || distance === undefined) {
        appendGeometryValueError(entry, "tangentOffset geometry value inputs are unavailable or invalid.");
        return;
      }
      const curveSide = entry.construction.curveSide
        ? evaluateGeometryValueCurveSide(entry.construction.curveSide, sourceOrder)
        : undefined;
      if (entry.construction.curveSide && curveSide === undefined) {
        appendGeometryValueError(entry, "tangentOffset geometry value curveSide must be convex or concave.");
        return;
      }
      const angleDeg = entry.construction.angleDeg
        ? evaluateGeometryValueScalar(entry.construction.angleDeg, sourceOrder)
        : undefined;
      if (!entry.construction.curveSide && angleDeg === undefined) {
        appendGeometryValueError(entry, "tangentOffset geometry value angle must be a finite number.");
        return;
      }
      const result = tangentOffsetPointGeometryKernel(
        line,
        base,
        curveSide !== undefined
          ? { kind: "curveSide", curveSide }
          : { kind: "angle", angleDeg: angleDeg ?? 0 },
        distance
      );
      if ("error" in result) {
        appendGeometryValueError(entry, `tangentOffset geometry value ${result.error}`);
        return;
      }
      value = { kind: "point", ...result.point };
    } else if (entry.construction.kind === "bezierExtremePoint") {
      if (entry.declaredInterfaceType !== "point") {
        appendGeometryValueError(entry, "Geometry value construction is incompatible with its declared interface type.");
        return;
      }
      const geometry = resolveGeometryValueProgramTarget(entry.construction.source.target, sourceOrder);
      if (!geometry || geometry.kind === "unavailable" || geometry.kind !== "bezierCurve") {
        appendGeometryValueError(entry, "Bezier feature-point construction requires a computed Bezier curve source.");
        return;
      }
      const segmentIndex = evaluateGeometryValueScalar(entry.construction.segmentIndex, sourceOrder);
      if (segmentIndex === undefined || !Number.isFinite(segmentIndex)) {
        appendGeometryValueError(entry, "bezierExtremePoint segmentIndex must be a finite number.");
        return;
      }
      if (!Number.isInteger(segmentIndex) || segmentIndex < 0) {
        appendGeometryValueError(entry, "bezierExtremePoint segmentIndex must be a non-negative integer.");
        return;
      }
      if (segmentIndex >= geometry.segments.length) {
        appendGeometryValueError(entry, `bezierExtremePoint segmentIndex ${segmentIndex} is outside the source Bezier segment range (${geometry.segments.length} segments).`);
        return;
      }
      const directionDeg = evaluateGeometryValueScalar(entry.construction.direction, sourceOrder);
      if (directionDeg === undefined || !Number.isFinite(directionDeg)) {
        appendGeometryValueError(entry, "bezierExtremePoint direction must be a finite number.");
        return;
      }
      const directionRad = degreesToRadians(normalizeDegrees360(directionDeg));
      const point = bezierExtremePointGeometryKernel(geometry.segments[segmentIndex], {
        x: Math.cos(directionRad),
        y: Math.sin(directionRad)
      });
      value = { kind: "point", ...point };
    } else if (entry.construction.kind === "bezierBulgePoint") {
      if (entry.declaredInterfaceType !== "point") {
        appendGeometryValueError(entry, "Geometry value construction is incompatible with its declared interface type.");
        return;
      }
      const geometry = resolveGeometryValueProgramTarget(entry.construction.source.target, sourceOrder);
      if (!geometry || geometry.kind === "unavailable" || geometry.kind !== "bezierCurve") {
        appendGeometryValueError(entry, "Bezier feature-point construction requires a computed Bezier curve source.");
        return;
      }
      const segmentIndex = evaluateGeometryValueScalar(entry.construction.segmentIndex, sourceOrder);
      if (segmentIndex === undefined || !Number.isFinite(segmentIndex)) {
        appendGeometryValueError(entry, "bezierBulgePoint segmentIndex must be a finite number.");
        return;
      }
      if (!Number.isInteger(segmentIndex) || segmentIndex < 0) {
        appendGeometryValueError(entry, "bezierBulgePoint segmentIndex must be a non-negative integer.");
        return;
      }
      if (segmentIndex >= geometry.segments.length) {
        appendGeometryValueError(entry, `bezierBulgePoint segmentIndex ${segmentIndex} is outside the source Bezier segment range (${geometry.segments.length} segments).`);
        return;
      }
      const point = bezierBulgePointGeometryKernel(geometry.segments[segmentIndex]);
      if (!point) {
        appendGeometryValueError(entry, "bezierBulgePoint selected segment has coincident endpoints, so its bulge chord is undefined.");
        return;
      }
      value = { kind: "point", ...point };
    } else if (entry.construction.kind === "segment") {
      if (entry.declaredInterfaceType !== "line" && entry.declaredInterfaceType !== "path") {
        appendGeometryValueError(entry, "Geometry value construction is incompatible with its declared interface type.");
        return;
      }
      const start = structuralPointForProgramPoint(entry.construction.start, sourceOrder);
      const end = structuralPointForProgramPoint(entry.construction.end, sourceOrder);
      if (start && end) {
        value = segmentGeometryKernel(start, end);
      }
    } else if (entry.construction.kind === "polarLine") {
      if (entry.declaredInterfaceType !== "line" && entry.declaredInterfaceType !== "path") {
        appendGeometryValueError(entry, "Geometry value construction is incompatible with its declared interface type.");
        return;
      }
      const start = structuralPointForProgramPoint(entry.construction.start, sourceOrder);
      const angleDeg = evaluateGeometryValueScalar(entry.construction.angleDeg, sourceOrder);
      const length = evaluateGeometryValueScalar(entry.construction.length, sourceOrder);
      if (start && angleDeg !== undefined && length !== undefined) {
        value = polarLineGeometryKernel(start, angleDeg, length);
      }
    } else if (entry.construction.kind === "arc") {
      if (entry.declaredInterfaceType !== "path") {
        appendGeometryValueError(entry, "Geometry value construction is incompatible with its declared interface type.");
        return;
      }
      const center = structuralPointForProgramPoint(entry.construction.center, sourceOrder);
      const radius = evaluateGeometryValueScalar(entry.construction.radius, sourceOrder);
      const startAngleDeg = evaluateGeometryValueScalar(entry.construction.startAngleDeg, sourceOrder);
      const endAngleDeg = evaluateGeometryValueScalar(entry.construction.endAngleDeg, sourceOrder);
      const direction = evaluateGeometryValueDirection(entry.construction.direction, sourceOrder);
      if (center && radius !== undefined && startAngleDeg !== undefined && endAngleDeg !== undefined && direction) {
        if (!(radius > 0)) {
          appendGeometryValueError(entry, "円弧の半径は0より大きい値で指定してください。");
          return;
        }
        value = arcGeometryKernel(center, radius, startAngleDeg, endAngleDeg, direction);
      }
    } else if (entry.construction.kind === "through") {
      if (entry.declaredInterfaceType !== "path") {
        appendGeometryValueError(entry, "Geometry value construction is incompatible with its declared interface type.");
        return;
      }
      const point1 = structuralPointForProgramPoint(entry.construction.point1, sourceOrder);
      const point2 = structuralPointForProgramPoint(entry.construction.point2, sourceOrder);
      const point3 = structuralPointForProgramPoint(entry.construction.point3, sourceOrder);
      const startAngleDeg = evaluateGeometryValueScalar(entry.construction.startAngleDeg, sourceOrder);
      const endAngleDeg = evaluateGeometryValueScalar(entry.construction.endAngleDeg, sourceOrder);
      if (point1 && point2 && point3 && startAngleDeg !== undefined && endAngleDeg !== undefined) {
        const throughValue = throughArcGeometryKernel(point1, point2, point3, startAngleDeg, endAngleDeg);
        if (!throughValue) {
          appendGeometryValueError(entry, "点1・点2・点3から円を作れません。3点が重複しているか、一直線上にあります。別の3点を指定してください。");
          return;
        }
        value = throughValue;
      }
    } else if (entry.construction.kind === "bezier") {
      if (entry.declaredInterfaceType !== "path") {
        appendGeometryValueError(entry, "Geometry value construction is incompatible with its declared interface type.");
        return;
      }
      const start = structuralPointForProgramPoint(entry.construction.start, sourceOrder);
      const end = structuralPointForProgramPoint(entry.construction.end, sourceOrder);
      const startAngleDeg = evaluateGeometryValueScalar(entry.construction.startAngleDeg, sourceOrder);
      const startLength = evaluateGeometryValueScalar(entry.construction.startLength, sourceOrder);
      const endAngleDeg = evaluateGeometryValueScalar(entry.construction.endAngleDeg, sourceOrder);
      const endLength = evaluateGeometryValueScalar(entry.construction.endLength, sourceOrder);
      const intermediates = entry.construction.intermediates.map((intermediate) => ({
        point: structuralPointForProgramPoint(intermediate.point, sourceOrder),
        angleDeg: evaluateGeometryValueScalar(intermediate.angleDeg, sourceOrder),
        incomingLength: evaluateGeometryValueScalar(intermediate.incomingLength, sourceOrder),
        outgoingLength: evaluateGeometryValueScalar(intermediate.outgoingLength, sourceOrder)
      }));
      if (
        !start || !end ||
        startAngleDeg === undefined || startLength === undefined ||
        endAngleDeg === undefined || endLength === undefined ||
        intermediates.some((intermediate) =>
          !intermediate.point ||
          intermediate.angleDeg === undefined ||
          intermediate.incomingLength === undefined ||
          intermediate.outgoingLength === undefined
        )
      ) {
        appendGeometryValueError(entry, "Bezier geometry value construction inputs are unavailable or invalid.");
        return;
      }
      const bezierValue = bezierGeometryKernel(
        start,
        end,
        startAngleDeg,
        startLength,
        endAngleDeg,
        endLength,
        intermediates.map((intermediate) => ({
          point: intermediate.point!,
          angleDeg: intermediate.angleDeg!,
          incomingLength: intermediate.incomingLength!,
          outgoingLength: intermediate.outgoingLength!
        }))
      );
      if (!bezierValue) {
        appendGeometryValueError(entry, "Bezier geometry value construction inputs are unavailable or invalid.");
        return;
      }
      value = bezierValue;
    } else if (entry.construction.kind === "polyline") {
      if (entry.declaredInterfaceType !== "path") {
        appendGeometryValueError(entry, "Geometry value construction is incompatible with its declared interface type.");
        return;
      }
      const closed = evaluateGeometryValueBoolean(entry.construction.closed, sourceOrder);
      const points = entry.construction.collection
        ? resolveGeometryValueCollection(entry.construction.collection, sourceOrder)?.map(point =>
            point?.kind === "point" ? { x: point.x, y: point.y } : undefined)
        : entry.construction.points.map(point => structuralPointForProgramPoint(point, sourceOrder));
      if (closed === undefined || !points || points.some((point) => !point)) {
        appendGeometryValueError(entry, "Polyline geometry value construction inputs are unavailable or invalid.");
        return;
      }
      const polylineValue = polylineGeometryKernel(points as StructuralPoint[], closed);
      if (!polylineValue) {
        appendGeometryValueError(entry, `Polyline geometry value construction requires at least ${closed ? 3 : 2} finite points.`);
        return;
      }
      value = polylineValue;
    } else if (entry.construction.kind === "extractInterval") {
      if (entry.declaredInterfaceType !== "path") {
        appendGeometryValueError(entry, "Geometry value construction is incompatible with its declared interface type.");
        return;
      }
      const source = resolveGeometryValueProgramTarget(entry.construction.source.target, sourceOrder);
      if (!source || source.kind === "unavailable") {
        geometryValueErrors.push({ occurrence: entry.occurrence, message: "Extract interval source is unavailable at runtime.", extract: { code: "unavailable-source" } });
        return;
      }
      const boundary = (bound: typeof entry.construction.left): ExtractBoundary | undefined =>
        typeof bound === "string" ? bound : structuralPointForProgramPoint(bound, sourceOrder);
      const left = boundary(entry.construction.left), right = boundary(entry.construction.right);
      if (left === undefined || right === undefined) {
        geometryValueErrors.push({ occurrence: entry.occurrence, message: "Extract interval boundary is unavailable at runtime.", extract: { code: "unavailable-boundary", boundary: left === undefined ? "left" : "right" } });
        return;
      }
      const result = extractPathInterval(source, left, right, "", "");
      if (!result.ok) {
        geometryValueErrors.push({ occurrence: entry.occurrence, message: `Extract interval failed: ${result.code}.`, extract: { code: result.code, ...(result.boundary ? { boundary: result.boundary } : {}) } });
        return;
      }
      const extracted = identityFreeGeometryValue(result.geometry);
      value = extracted?.kind === "joinedPath"
        ? { ...extracted, extractionStations: { left: result.left, right: result.right } }
        : undefined;
    } else if (entry.construction.kind === "joinedPath") {
      if (entry.declaredInterfaceType !== "path") {
        appendGeometryValueError(entry, "Geometry value construction is incompatible with its declared interface type.");
        return;
      }
      const closed = evaluateGeometryValueBoolean(entry.construction.closed, sourceOrder);
      const sources = (entry.construction.collection
        ? resolveGeometryValueCollection(entry.construction.collection, sourceOrder)
        : entry.construction.paths.map(source => resolveGeometryValueProgramTarget(source.target, sourceOrder))
      )?.map(geometry => geometry && geometry.kind !== "unavailable" && isLineLikeGeometryInput(geometry) ? geometry : undefined);
      if (closed === undefined || !sources || sources.some((source) => !source)) {
        appendGeometryValueError(entry, "Join geometry value construction inputs are unavailable or invalid.");
        return;
      }
      const result = joinedPathGeometryValueKernel(sources as Array<ComputedGeometry | ComputedGeometryValue>, closed);
      if ("error" in result) {
        appendGeometryValueError(entry, result.error);
        return;
      }
      value = result;
    } else if (entry.construction.kind === "transformCopy") {
      if (entry.declaredInterfaceType !== "path" && entry.declaredInterfaceType !== "point") {
        appendGeometryValueError(entry, "Geometry value construction is incompatible with its declared interface type.");
        return;
      }
      const startPoint = structuralPointForProgramPoint(entry.construction.startPoint, sourceOrder);
      const endPoint = entry.construction.endPoint === null
        ? startPoint
        : structuralPointForProgramPoint(entry.construction.endPoint, sourceOrder);
      const scale = evaluateGeometryValueScalar(entry.construction.scale, sourceOrder);
      const angleDeg = evaluateGeometryValueScalar(entry.construction.angleDeg, sourceOrder);
      const mirrorX = evaluateGeometryValueBoolean(entry.construction.mirrorX, sourceOrder);
      if (!startPoint || !endPoint || scale === undefined || angleDeg === undefined || mirrorX === undefined) {
        appendGeometryValueError(entry, "transformCopy geometry value construction inputs are unavailable or invalid.");
        return;
      }
      if (scale <= 0) {
        appendGeometryValueError(entry, "transformCopy geometry value construction scale must be a finite positive number.");
        return;
      }
      const geometry = resolveGeometryValueProgramTarget(entry.construction.source.target, sourceOrder);
      const transform = { kind: "transform" as const, startPoint, endPoint, scale, angleDeg, mirrorX };
      if (entry.declaredInterfaceType === "point" && geometry?.kind === "point") {
        const point = transformPoint(geometry, transform);
        if (point) value = { kind: "point", ...point };
      } else if (entry.declaredInterfaceType === "path" && geometry && geometry.kind !== "unavailable" && isLineLikeGeometryInput(geometry)) {
        value = copyPathGeometry(sourceSegmentsForGeometry(geometry), transform,
          "closed" in geometry && geometry.closed === true) ?? undefined;
        if (!value) appendGeometryValueError(entry, "transformCopy geometry value construction produced no transformed segments.");
      } else {
        appendGeometryValueError(entry, entry.declaredInterfaceType === "point"
          ? "transformCopy member source is unavailable or invalid."
          : "transformCopy member source is unavailable or non-line-like.");
        return;
      }
    } else if (entry.construction.kind === "mirrorCopy") {
      appendGeometryValueError(entry, "mirrorCopy is a display-only preview and cannot produce a path value.");
      return;
    } else if (entry.construction.kind === "offsetPath") {
      if (entry.declaredInterfaceType !== "path") {
        appendGeometryValueError(entry, "Geometry value construction is incompatible with its declared interface type.");
        return;
      }
      const distance = evaluateGeometryValueScalar(entry.construction.distance, sourceOrder);
      const side = evaluateGeometryValueSide(entry.construction.side, sourceOrder);
      const closed = evaluateGeometryValueBoolean(entry.construction.closed, sourceOrder);
      const suppressTrimWarnings = evaluateGeometryValueBoolean(entry.construction.suppressTrimWarnings, sourceOrder);
      const sources = (entry.construction.collection
        ? resolveGeometryValueCollection(entry.construction.collection, sourceOrder)
        : entry.construction.sources.map(source => resolveGeometryValueProgramTarget(source.target, sourceOrder))
      )?.map(geometry => geometry && geometry.kind !== "unavailable" && isLineLikeGeometryInput(geometry) ? geometry : undefined);
      if (
        distance === undefined || side === undefined || closed === undefined || suppressTrimWarnings === undefined ||
        !sources || sources.some((source) => !source)
      ) {
        appendGeometryValueError(entry, "Offset geometry value construction inputs are unavailable or invalid.");
        return;
      }
      const result = buildOffsetLineGeometry({
        elementId: "",
        name: "geometry value",
        baseLineIds: [],
        baseGeometries: sources as Array<ComputedGeometry | ComputedGeometryValue>,
        offset: side === "right" ? distance : -distance,
        closed,
        suppressTrimWarnings
      });
      if (result.error) {
        appendGeometryValueError(entry, result.error);
        return;
      }
      if (result.geometry) value = offsetLineGeometryValueKernel(result.geometry);
    }
    if (value) {
      computedGeometryValues.set(geometryValueOccurrenceKey(entry.occurrence), { occurrence: entry.occurrence, value });
    }
  };

  const geometryValueProgram = options.geometryValueProgram ?? [];
  const carryReleaseOccurrences=geometryCollectionCarryReleaseOccurrenceKeys(options.bindingVersions?.immutableForGroups,geometryCollectionNodesByValueId);
  const evaluatedGeometryValueEntries = new Set<number>();
  // Preserve scalar-only Module values, while holding a selector whose active
  // geometry prerequisite is outside its excluded instance's evaluation limit.
  const moduleInstanceIdByGeometryValuePath = new Map<string, ElementId>();
  for (const snapshot of instanceSnapshots) {
    const instancePath = snapshot.instancePath ?? options.moduleMaterialization?.runtimeIdentityByElementId.get(snapshot.instanceId)?.path ??
      options.moduleMaterialization?.originByRuntimeElementId.get(snapshot.instanceId)?.instancePath;
    if (instancePath?.length) {
      moduleInstanceIdByGeometryValuePath.set(JSON.stringify(instancePath), snapshot.instanceId);
    }
  }
  const geometryValueEntryBlockedByExcludedModulePrerequisite = (
    entry: (typeof geometryValueProgram)[number],
    branchSelections: ReadonlyMap<string, string>
  ) => {
    const instancePath = entry.occurrence.instancePath;
    const instanceId = moduleInstanceIdByGeometryValuePath.get(JSON.stringify(instancePath));
    const dependencyGraph = options.typedDependencyGraph;
    if (instanceId === undefined || moduleInstanceIdsWithinEvaluationLimit.has(instanceId) || !dependencyGraph) return false;
    const endpointId = `geometry-value:${geometryValueOccurrenceKey(entry.occurrence)}`;
    return dependencyGraph.edges.some((edge) => {
      const dependencyId = typedDependencyEndpointId(edge.to);
      const isGeometryPrerequisite = edge.to.kind === "element" || edge.to.kind === "geometry-stage" ||
        edge.to.kind === "module-occurrence" || edge.to.kind === "transformation-recipe" ||
        (edge.to.kind === "binding" && typedDependencyBindingHasActiveGeometryPrerequisite(
          dependencyGraph,
          edge.to.id,
          branchSelections
        ));
      return typedDependencyEndpointId(edge.from) === endpointId &&
        graphEdgeIsActive(edge) &&
        isGeometryPrerequisite &&
        !endpointIsReady(dependencyId);
    });
  };
  let geometryValuePrerequisitesReady: (endpointId: string) => boolean = () => true;
  const evaluateGeometryValuesThrough = (
    executionPosition: number,
    sourceExecutionPosition: number,
    branchSelections: ReadonlyMap<string, string>
  ) => {
    const orderedEntries = Array.from(geometryValueProgram.entries());
    orderedEntries.sort(([leftIndex, left], [rightIndex, right]) =>
      (geometryValueEndpointRankById.get(`geometry-value:${geometryValueOccurrenceKey(left.occurrence)}`) ?? left.executionPosition) -
        (geometryValueEndpointRankById.get(`geometry-value:${geometryValueOccurrenceKey(right.occurrence)}`) ?? right.executionPosition) ||
      leftIndex - rightIndex
    );
    for (const [index, entry] of orderedEntries) {
      const endpointId = `geometry-value:${geometryValueOccurrenceKey(entry.occurrence)}`;
      const releasePosition = geometryValueEndpointRankById.get(endpointId) ?? entry.executionPosition;
      const pendingController = Number.isFinite(sourceExecutionPosition) && options.typedDependencyGraph
        ? typedDependencyControllerCandidates(options.typedDependencyGraph, branchSelections).some((candidate) =>
            candidate.sourceEndpointId === endpointId && !branchSelections.has(candidate.controllerId)
          )
        : false;
      if (evaluatedGeometryValueEntries.has(index) ||
          (moduleDemand&&!moduleDemand.allowsGeometryValue(entry))||
          geometryValueEntryBlockedByExcludedModulePrerequisite(entry, branchSelections) ||
          // For eager carry snapshot producers the authored source clock is
          // the release fence; a later carry read may shift topological rank.
          // Other values (including deferred exports) keep their graph rank.
          // Every value still requires its actual prerequisites/controllers.
          (releasePosition > executionPosition && !(linearMutationOrderingActive && !entry.lazy && carryReleaseOccurrences.has(geometryValueOccurrenceKey(entry.occurrence)))) ||
          (linearMutationOrderingActive &&
            (entry.sourceExecutionPosition ?? entry.executionPosition) > sourceExecutionPosition) ||
          (Number.isFinite(executionPosition) && !geometryValuePrerequisitesReady(endpointId)) ||
          pendingController) continue;
      if (!entry.lazy) evaluateGeometryValueEntry(entry);
      evaluatedGeometryValueEntries.add(index);
    }
  };

  const advanceLinearBindingsBefore = (element: CadElement, sourceElement?: CadElement) => {
    if (!linearMutationEnabled) return;
    const sourceId = (sourceElement ?? element).id;
    const statement = options.statementInfoByElementId?.get(sourceId);
    const immutableExecutionOwner = element.type === "forGroup"
      ? options.forGroupMutationOwnerByElementId?.get(sourceId)
      : undefined;
    const sourceOrder = immutableExecutionOwner?.entrySourceOrder ??
      options.scalarExecutionPositionByElementId?.get(sourceId) ??
      options.scalarExecutionPositionByElementId?.get(element.id) ??
      statement?.statementIndex ?? options.sourceExecutionPositionByElementId?.get(element.id);
    const hasDiscreteExecutionPosition =
      options.scalarExecutionPositionByElementId?.has(sourceId) === true ||
      options.scalarExecutionPositionByElementId?.has(element.id) === true;
    if (sourceOrder === undefined) {
      throw new Error(
        `evaluateElements: no compiled source execution position for ${sourceId}`
      );
    }
    const isExplicitDiscreteEntry =
      immutableExecutionOwner?.entrySourceOrder !== undefined && Number.isInteger(immutableExecutionOwner.entrySourceOrder);
    const beforeStatementSourceOrder = element.type !== "forGroup"
      ? sourceOrder
      : isExplicitDiscreteEntry || (hasDiscreteExecutionPosition && immutableExecutionOwner?.entrySourceOrder === undefined)
        ? sourceOrder
        : sourceOrder + 0.5;
    const currentDependencyExecutionPosition = typedDependencyEndpointRankById.get(`element:${sourceId}`) ??
      typedDependencyEndpointRankById.get(`element:${element.id}`);
    const dependencyReadyVersionIds = dependencyReadyVersionIdsForSourceOrder(sourceOrder);
    // `beforeStatement` deliberately excludes a set on this same source line.
    linearMutationResolver!.advanceTo({
      kind: "beforeStatement",
      // Discrete compiler event maps give each group header its own source
      // position, so no half-step is needed there. Retain the legacy midpoint
      // only for statement-index callers and module carry boundaries that
      // already encode an explicit midpoint.
      sourceOrder: beforeStatementSourceOrder,
      dependencyExecutionPosition: dependencyExecutionPositionForSourceOrder(
        sourceOrder,
        currentDependencyExecutionPosition
      )
    }, dependencyReadyVersionIds, dependencyScheduledPrerequisiteVersionIdsByVersionId);
  };

  const pushGeneratedVisibilityState = (
    generatedElement: CadElement,
    templateElement: CadElement,
    forGroupElement: CadElement,
    firstAdmission:boolean
  ) => {
    const drawableScope=!moduleDemand?.isSparseTemplate(templateElement.id);
    if (firstAdmission&&drawableScope&&(orderedVisibleEntries.size || orderedEnabledEntries.size)) {
      orderedGeneratedVisibility.push({ id: generatedElement.id, loopId: forGroupElement.id, templateId: templateElement.id });
    }
    if (
      drawableScope && effectiveVisibleIds.has(forGroupElement.id) &&
      effectiveVisibleIds.has(templateElement.id)
    ) {
      effectiveVisibleIds.add(generatedElement.id);
    }
    if (baseEffectiveEnabledIds.has(templateElement.id)) {
      effectiveEnabledIds.add(generatedElement.id);
    }
  };

  // Demand replay re-enters the live generated container, but its
  // exact occurrence remains a single runtime metadata admission.
  const admitGeneratedRuntimeElement = (generatedElement:CadElement,templateElement:CadElement|undefined,forGroupElement:CadElement) => {
    const index=generatedRuntimeIndexes?.get(generatedElement.id);
    if(index===undefined){
      generatedRuntimeIndexes?.set(generatedElement.id,runtimeElements.length);
      runtimeElements.push(generatedElement);
    }else runtimeElements[index]=generatedElement;
    runtimeElementsById.set(generatedElement.id,generatedElement);
    if(templateElement)pushGeneratedVisibilityState(generatedElement,templateElement,forGroupElement,index===undefined);
  };

  const attributeGeneratedControlErrors = (start: number, element: CadElement, templateId: ElementId) => {
    if (element.type !== "group" && element.type !== "conditionalGroup" && element.type !== "forGroup") return;
    for (let index = start; index < errors.length; index++) {
      const error = errors[index]!;
      if (error.elementId === element.id) error.generatedTemplateElementId = templateId;
    }
  };

  const forGroupRangeError = (
    element: CadElement,
    error: Exclude<ReturnType<typeof forGroupRangeValues>, { values: number[] }>["error"]
  ) => {
    const message = (() => {
      switch (error) {
        case "non-finite-min": return `${element.name} の min は有限の値にしてください。`;
        case "non-finite-max": return `${element.name} の max は有限の値にしてください。`;
        case "non-finite-step": return `${element.name} の step は有限の値にしてください。`;
        case "min-greater-than-max": return `${element.name} の min は max 以下にしてください。`;
        case "non-positive-step": return `${element.name} の step は0より大きい値にしてください。`;
        case "iteration-limit": return `${element.name} の範囲は1000回以下にしてください。`;
      }
    })();
    errors.push({
      elementId: element.id,
      elementName: element.name,
      missingDependencyId: element.id,
      missingDependencyName: element.name,
      message
    });
  };

  const inactiveConditionalGroupId = (element: CadElement) => {
    let child = element;
    let parentId = child.parentGroupId;
    const visited = new Set<ElementId>();
    while (parentId && !visited.has(parentId)) {
      visited.add(parentId);
      const parent = runtimeElementsById.get(parentId);
      if (!parent) return null;
      if (isConditionalGroupElement(parent)) {
        const activeBranch = conditionalGroupStates.get(parent.id);
        const branch = child.conditionalBranch ?? "then";
        if (activeBranch !== branch) return parent.id;
      }
      child = parent;
      parentId = parent.parentGroupId;
    }
    return null;
  };

  const refreshModuleDemand=()=>{
    if(!moduleDemand)return false;
    const changed=moduleDemand.refresh(elements,evaluatedElementIds,templateDescendantIds,conditionalGroupStates,
      conditionalBranchSelections,element=>!inactiveConditionalGroupId(element));
    if(changed){
      dependencyScheduleDirty = true;
      linearMutationResolver?.setModuleDemand(moduleDemand.sparseBindingIds,moduleDemand.demandedBindings());
      for(const owner of moduleDemand.expandedFrameDemandOwners()){
        if(completedElementIds.delete(owner)){
          const element=elementsById.get(owner);
          if(element&&!pendingElements.some(candidate=>candidate.id===owner))pendingElements.unshift(element);
        }
      }
      for(const id of moduleDemand.sparseInstanceIds){capturedInstanceIds.delete(id);completedModuleInstanceIds.delete(id);instanceBaseGeometry.delete(id);}
    }
    return changed;
  };

  const iterationLocalVariables = (bindings: readonly ForGroupIterationBinding[]) => {
    const localVariableValues = new Map<string, number>();
    const localVariableNames = new Map<string, string>();
    for (const binding of bindings) {
      const scalarValue = binding.scalarValueOverride;
      if (scalarValue && (scalarValue.status !== "ok" || scalarValue.value.kind !== "number")) continue;
      const value = scalarValue?.status === "ok" && scalarValue.value.kind === "number"
        ? scalarValue.value.value
        : binding.value;
      localVariableNames.set(binding.id, binding.name);
      localVariableNames.set(binding.name, binding.name);
      localVariableValues.set(binding.id, value);
      localVariableValues.set(binding.name, value);
    }
    return { localVariableValues, localVariableNames };
  };

  const recordScopedGeneratedLoop=(runtime:CadElement,template:CadElement,frame:ReadonlyMap<ElementId,ElementId>,
    count:number | "failed",path:readonly ForGroupGeneratedOccurrenceStep[],ownedTemplates?:readonly CadElement[])=>{
    const scope=generatedOrdinalScope(template.id,(owner,id)=>publishedModuleOwners.lookup(owner,id),elementsById,frame);
    if(scope?.kind!=="generated-module"||frame.get(template.id)!==runtime.id)return;
    let parentId=template.parentGroupId;
    let parentLoop:ElementId|undefined;
    while(parentId&&parentId!==scope.owner){
      const parent=elementsById.get(parentId);
      if(!parent)return;
      if(isForGroupElement(parent)){parentLoop=parent.id;break;}
      parentId=parent.parentGroupId;
    }
    if(!parentLoop&&parentId!==scope.owner)return;
    const parentRuntime=parentLoop===undefined?undefined:frame.get(parentLoop);
    const parentSteps=parentLoop===undefined?[]:path.filter(step=>step.templateForGroupId===parentLoop);
    if(parentLoop!==undefined&&(parentRuntime===undefined||parentSteps.length!==1))return;
    const parentStep=parentSteps[0];
    scopedGeneratedExpectedCounts.record(scope.runtimeOwner,template.id,runtime.id,parentLoop,count,
      (ownedTemplates??forGroupOwnedTemplateElements(elements,template.id)).map(row=>row.id),
      parentRuntime!==undefined&&parentStep?{runtimeLoop:parentRuntime,ordinal:parentStep.iterationIndex}:undefined);
    retainedScopedOrdinalEvents.settle(scope.runtimeOwner,scopedGeneratedExpectedCounts);
  };

  const retainedVersionValues=new Map<string,ScalarEvaluation>();
  const ownerTemplateByStatement=new Map([...options.forGroupMutationOwnerByElementId??[],...options.moduleForGroupExecutionOwnerByElementId??[]]
    .map(([template,owner])=>[owner.ownerStatementId,template]));
  const conditionalOwnerByTemplate=new Map([...options.conditionalOwnerStatementIdByElementId??[],...options.moduleConditionalOwnerStatementIdByElementId??[]]);
  const conditionalTemplateByOwner=new Map([...conditionalOwnerByTemplate].map(([template,owner])=>[owner,template]));
  const bindingOwnerById=new Map((options.bindingVersions?.versions??[]).flatMap(version=>{
    const owner=[...version.control.ownerChain].reverse().find(part=>part.kind==="forGroup");
    const template=owner&&ownerTemplateByStatement.get(owner.ownerStatementId);
    return template?[[version.bindingId,template] as const]:[];
  }));
  const retainedBindingKey=(binding:BindingId,path:readonly ForGroupGeneratedOccurrenceStep[])=>{
    const template=bindingOwnerById.get(binding),depth=path.findIndex(step=>step.templateForGroupId===template);
    return JSON.stringify(["binding",binding,depth===-1?path:path.slice(0,depth+1)]);
  };
  const retainedElementKey=(id:ElementId)=>`element:${id}`;
  type RetainedFrontier={
    waits:ScopedOrdinalWait[];dependencies:string[];selection:RetainedOrderedFrameSelection;
    bindingReceipts:Map<BindingId,string>;controlReceipts:Map<string,ElementId>;
  };
  const retainedFrontier=(
    endpoint:string,frameIds:ReadonlyMap<ElementId,ElementId>,path:readonly ForGroupGeneratedOccurrenceStep[],
    frame:import("@nuinuicad/nui-language").ForGroupExecutionFrame<ScalarEvaluation>,sourceOrder:number,
    conditionalOwners:readonly string[]=[],pendingOutput?:BindingId,ownController?:string
  ):RetainedFrontier|undefined=>{
    const graph=options.typedDependencyGraph;
    if(!graph||!path.length||!retainedScopedOrdinalEvents.hasPending())return undefined;
    const dependencies=new Set<string>(),waits=new Map<string,ScopedOrdinalWait>();
    const requiredBindings=new Set<BindingId>(),pendingBindings=new Set<BindingId>();
    const requiredControls=new Set<string>(),pendingControls=new Set<string>();
    const bindingReceipts=new Map<BindingId,string>(),controlReceipts=new Map<string,ElementId>();
    const addPending=(key:string)=>{
      const event=retainedScopedOrdinalEvents.event(key);
      if(!event)return false;
      dependencies.add(key);
      for(const wait of event.waits??[event.wait])waits.set(JSON.stringify([wait.scope,wait.template,wait.producer]),wait);
      return true;
    };
    const addBinding=(binding:BindingId)=>{
      const key=retainedBindingKey(binding,path);
      if(addPending(key)){pendingBindings.add(binding);bindingReceipts.set(binding,key);}
      else if(frame.read(binding)!==undefined)requiredBindings.add(binding);
    };
    const addControl=(owner:string)=>{
      if(!knownConditionalMutationOwnerIds.has(owner))return;
      const template=conditionalTemplateByOwner.get(owner),runtime=template&&frameIds.get(template);
      if(!runtime)return;
      if(addPending(retainedElementKey(runtime))){
        pendingControls.add(owner);controlReceipts.set(owner,runtime);
      }else if(conditionalGroupStates.has(runtime))requiredControls.add(owner);
    };
    const guardSelections=new Map<string,{branch:string;evaluation:ScalarEvaluation}>();
    const frameLookup=(binding:BindingId):ScalarEvaluation=>{
      const actual=frame.read(binding);
      if(typeof actual==="number")return {status:"ok",type:{kind:"number"},value:{kind:"number",value:actual}};
      return actual??unavailableScalarBinding();
    };
    const selectedGuardLocals=(activation:import("@nuinuicad/nui-language").TypedDependencyActivation|undefined,conditional:boolean)=>{
      if(!conditional)return new Map<BindingId,ScalarEvaluation>();
      if(!activation?.guards.length)return undefined;
      const locals=new Map<BindingId,ScalarEvaluation>();
      for(const guard of activation.guards){
        if(guard.staticSelection==="selected")continue;
        if(guard.staticSelection==="unselected")return undefined;
        let selection=guardSelections.get(guard.controllerId);
        if(!selection&&guard.controllerExpression&&guard.controllerKind!=="geometry-value-coalesce"){
          let evaluation:ScalarEvaluation;
          const previousProbe=retainedGuardProbe;retainedGuardProbe=true;
          try{
            evaluation=evaluateTypedExpressionWithoutDemand(guard.controllerExpression,scalarEnvironmentForEvaluation(sourceOrder,id=>locals.get(id)??frameLookup(id)));
          }catch(error){
            if(error instanceof GeometryMaterializationDemand)return undefined;
            throw error;
          }finally{retainedGuardProbe=previousProbe;}
          const branch=typedDependencyScalarControllerBranch(evaluation,[guard.branch]);
          if(branch){selection={branch,evaluation};guardSelections.set(guard.controllerId,selection);}
        }
        if(selection?.branch!==guard.branch)return undefined;
        const evaluation=selection.evaluation;
        if(selection.branch==="match:some"&&guard.controllerBinderId&&evaluation.status==="ok"&&evaluation.type.kind==="optional"&&evaluation.value.kind!=="none")
          locals.set(guard.controllerBinderId,{status:"ok",type:evaluation.type.valueType,value:evaluation.value} as ScalarEvaluation);
      }
      return locals;
    };
    const edgeSelected=(edge:import("@nuinuicad/nui-language").TypedDependencyEdge)=>{
      const alternatives=graph.retainedLogicalActivationByEdge?.get(typedDependencyEdgeIdentity(edge));
      return alternatives?alternatives.some(activation=>selectedGuardLocals(activation,true)!==undefined):
        selectedGuardLocals(edge.activation,edge.requiredness==="conditional")!==undefined;
    };
    const visited=new Set<string>(),pending=[endpoint];
    while(pending.length){
      const key=pending.pop()!;if(visited.has(key))continue;visited.add(key);
      for(const read of graph.orderedGeneratedOccurrenceReads?.get(key)??[]){
        if(read.targetSourceOrder>=sourceOrder)continue;
        const roster=generatedOrdinalRoster(read.templateElementId,forGroupGeneratedRows,elementsById,frameIds);
        if(!roster?.rows.some(row=>retainedScopedOrdinalEvents.event(retainedElementKey(row.generatedElementId))))continue;
        const locals=selectedGuardLocals(read.activation,!!read.activation?.guards.length);
        if(!locals)continue;
        let evaluation:ScalarEvaluation;
        const previousProbe=retainedGuardProbe;retainedGuardProbe=true;
        try{
          evaluation=evaluateTypedExpressionWithoutDemand(read.index,scalarEnvironmentForEvaluation(sourceOrder,id=>{
            if(locals.has(id))return locals.get(id)!;
            if(frame.read(id)!==undefined)requiredBindings.add(id);
            return frameLookup(id);
          }));
        }catch(error){if(error instanceof GeometryMaterializationDemand)continue;throw error;}
        finally{retainedGuardProbe=previousProbe;}
        if(evaluation.status!=="ok"||evaluation.value.kind!=="number"||!Number.isSafeInteger(evaluation.value.value)||evaluation.value.value<0)continue;
        const row=roster.rows[evaluation.value.value];
        if(row)addPending(retainedElementKey(row.generatedElementId));
      }
      for(const edge of graph.directByEndpointId.get(key)??[]){
        if(edge.reason||edge.moduleCompletion||edge.temporalCarryDemand||edge.moduleConservativeSchedulingOwner||edge.generatedSelectionStage||edge.moduleCarryDemandOnly||(graph.orderedGeneratedOccurrenceReads?.get(key)??[]).some(read=>orderedGeneratedReadOwnsStage(read,edge)))continue;
        const target=edge.to;
        const possiblePending=target.kind==="binding"?retainedScopedOrdinalEvents.event(retainedBindingKey(target.id,path)):
          target.kind==="version"?(()=>{const version=options.bindingVersions?.versionsById.get(target.id);return version&&retainedScopedOrdinalEvents.event(retainedBindingKey(version.bindingId,path));})():
          target.kind==="element"||target.kind==="geometry-stage"?(()=>{const runtime=frameIds.get(target.kind==="element"?target.id:target.ownerId);return runtime&&retainedScopedOrdinalEvents.event(retainedElementKey(runtime));})():target.kind==="geometry-value";
        // No controller probe is needed to capture an existing immutable
        // lexical slot; never evaluate unrelated guarded prerequisites just
        // because a different retained event exists somewhere in the scope.
        const selected=possiblePending?edgeSelected(edge):edge.requiredness!=="conditional";
        // If an actual required controller is itself pending, future selected
        // branch inputs must read their already-existing original slots.
        // Retain those present slots without executing an unselected branch.
        if(target.kind==="binding"&&!selected){if(frame.read(target.id)!==undefined)requiredBindings.add(target.id);continue;}
        if(!selected)continue;
        if(target.kind==="binding"){addBinding(target.id);continue;}
        if(target.kind==="version"){
          const version=options.bindingVersions?.versionsById.get(target.id);
          if(version)addBinding(version.bindingId);
          continue;
        }
        if(target.kind==="element"||target.kind==="geometry-stage"){
          const template=target.kind==="element"?target.id:target.ownerId;
          const runtime=frameIds.get(template);
          if(runtime)addPending(retainedElementKey(runtime));
          const owner=conditionalOwnerByTemplate.get(template);
          if(owner)addControl(owner);
          continue;
        }
        if(target.kind==="geometry-value")pending.push(typedDependencyEndpointId(target));
      }
    }
    for(const owner of conditionalOwners)addControl(owner);
    if(!dependencies.size||!waits.size)return undefined;
    if(pendingOutput)pendingBindings.add(pendingOutput);
    if(ownController&&knownConditionalMutationOwnerIds.has(ownController))pendingControls.add(ownController);
    const collectionCarries=new Set<string>();
    for(const step of path){
      const owner=options.forGroupMutationOwnerByElementId?.get(step.templateForGroupId)?.ownerStatementId??step.templateForGroupId;
      for(const carry of options.bindingVersions?.immutableForGroups?.get(owner)?.collectionCarries??[])
        if(linearMutationResolver?.hasCollectionCarrySnapshot(carry.collectionValueId))collectionCarries.add(carry.collectionValueId);
    }
    // The canonical lazy collection snapshot may reference the actual lexical
    // frame independently of the scalar graph (carry collection reads have no
    // ordinary binding edge). Capture its existing immutable slots, never
    // force or evaluate a potential member during admission.
    if(collectionCarries.size||activeIterationRecordValues.size)for(const id of frame.visibleBindings().keys())if(!pendingBindings.has(id))requiredBindings.add(id);
    return {waits:[...waits.values()],dependencies:[...dependencies],bindingReceipts,controlReceipts,
      selection:{requiredBindings,pendingBindings,requiredControls,pendingControls,collectionCarries}};
  };
  const captureRetainedLexicalGeometry=(path:readonly ForGroupGeneratedOccurrenceStep[])=>{
    const carryIds=new Set<string>(),collectionIds=new Set<string>();
    for(const step of path){
      const owner=options.forGroupMutationOwnerByElementId?.get(step.templateForGroupId)?.ownerStatementId??step.templateForGroupId;
      const plan=options.bindingVersions?.immutableForGroups?.get(owner);
      for(const carry of plan?.geometryCarries??[])carryIds.add(carry.bindingId);
      for(const carry of plan?.geometryCollectionCarries??[])collectionIds.add(carry.collectionValueId);
    }
    return {geometry:new Map(activeGeometryMembersByBinderId),none:new Set(explicitNoneGeometryBinders),records:new Map(activeIterationRecordValues),
      carryIds,collectionIds,carries:new Map([...carryIds].map(id=>[id,geometryCarryValues.get(id)])),
      collections:new Map([...collectionIds].map(id=>[id,geometryCollectionNodesByValueId.get(id)]))};
  };
  const withRetainedLexicalGeometry=<T>(snapshot:ReturnType<typeof captureRetainedLexicalGeometry>,run:()=>T):T=>{
    const previousGeometry=new Map(activeGeometryMembersByBinderId),previousNone=new Set(explicitNoneGeometryBinders),previousRecords=new Map(activeIterationRecordValues);
    const previousCarries=new Map([...snapshot.carryIds].map(id=>[id,geometryCarryValues.get(id)]));
    const previousCollections=new Map([...snapshot.collectionIds].map(id=>[id,geometryCollectionNodesByValueId.get(id)]));
    const install=<V>(map:Map<string,V>,values:ReadonlyMap<string,V|undefined>)=>{
      for(const [id,value] of values)if(value===undefined)map.delete(id);else map.set(id,value);
    };
    const lexical=(geometry:typeof previousGeometry,none:typeof previousNone,records:typeof previousRecords)=>{
      activeGeometryMembersByBinderId.clear();explicitNoneGeometryBinders.clear();activeIterationRecordValues.clear();
      for(const [id,member] of geometry)activeGeometryMembersByBinderId.set(id,member);
      for(const id of none)explicitNoneGeometryBinders.add(id);
      for(const [id,record] of records)activeIterationRecordValues.set(id,record);
    };
    lexical(snapshot.geometry,snapshot.none,snapshot.records);install(geometryCarryValues,snapshot.carries);install(geometryCollectionNodesByValueId,snapshot.collections);
    try{return run();}finally{
      lexical(previousGeometry,previousNone,previousRecords);install(geometryCarryValues,previousCarries);install(geometryCollectionNodesByValueId,previousCollections);
    }
  };
  const retainedInputs=(context:RetainedOrderedFrameContext,frontier:RetainedFrontier)=>{
    for(const [binding,key] of frontier.bindingReceipts)context.frame.declareLocal(binding,retainedVersionValues.get(key)??unavailableScalarBinding());
    for(const [owner,runtime] of frontier.controlReceipts)context.settleControl(owner,conditionalGroupStates.get(runtime)??null);
  };
  let resumingRetainedGeneratedEvent=false;
  const deferredCarryOwners=new Set<ElementId>();
  const failedGeneratedCalls=new Set<ElementId>();
  let nestedCarryReplayRequested=false;
  const evaluateRuntimeElement = (
    element: CadElement,
    sourceElement?: CadElement,
    ancestorIterationVariables: ForGroupIterationBinding[] = [],
    ancestorElementIdMap: ReadonlyMap<ElementId, ElementId> = new Map(),
    ancestorOccurrencePath: readonly ForGroupGeneratedOccurrenceStep[] = []
  ) => {
    const previousOwner = actualReads?.owner;
    const restoreGeneratedReadConsumer=generatedReadAvailability?.enter("element",element.id);
    if (actualReads) actualReads.owner = `element:${element.id}`;
    const previousFrameElementIds=activeForGroupElementIdMap;
    try {
    activeForGroupElementIdMap = ancestorElementIdMap;
    if(!resumingRetainedGeneratedEvent)advanceLinearBindingsBefore(element, sourceElement);
    if(moduleDemand)captureReadyModuleInstanceBases();
    const inactiveGroupId = inactiveConditionalGroupId(element);
    if (inactiveGroupId) {
      // The generic visibility gate also treats an unresolved controller as
      // inactive. Only a settled opposite branch is a proof of zero children.
      const branch=conditionalGroupStates.get(inactiveGroupId);
      if(isForGroupElement(element)&&(branch==="then"||branch==="else"))
        recordScopedGeneratedLoop(element,sourceElement??element,ancestorElementIdMap,0,ancestorOccurrencePath);
      conditionInactiveElementIds.add(element.id);
      disabledByGroupId.set(element.id, inactiveGroupId);
      if(element.type==="moduleInstance"){
        const snapshot=instanceSnapshots.find(candidate=>candidate.instanceId===element.id);
        const path=snapshot?.instancePath??options.moduleMaterialization?.originByRuntimeElementId.get(element.id)?.runtimeInstancePath;
        if(path?.length){
          inactiveGeometryValueInstancePaths.push(path);
          for(const [key,row] of computedGeometryValues)if(inactiveGeometryValueOccurrence(row.occurrence))computedGeometryValues.delete(key);
          for(const [key,occurrence] of explicitNoneGeometryValues)if(inactiveGeometryValueOccurrence(occurrence))explicitNoneGeometryValues.delete(key);
          for(const failures of [geometryValueErrors,retiredGeometryValueErrors])
            for(let i=failures.length-1;i>=0;i--)
              if(inactiveGeometryValueOccurrence(failures[i]!.occurrence))failures.splice(i,1);
        }
      }
      return;
    }

    const sourceElementId = (sourceElement ?? element).id;
    const enabledEntry = !sourceElement ? orderedEnabledEntries.get(element.id) : undefined;
    // Discount only this leaf's own pending gate; a disabled ancestor and an
    // element outside the evaluated prefix are still ineligible.
    const deferredOwnDisabled = enabledEntry && evaluatedElementIds.has(element.id) &&
      effectiveElementActivity(element, activities).disabledByElementId === element.id;
    if (!baseEffectiveEnabledIds.has(sourceElementId) && !deferredOwnDisabled) {
      return;
    }
    const unavailableModulePrerequisite = unavailableModulePrerequisiteForElement(sourceElementId);
    const sourceOrder = options.scalarExecutionPositionByElementId?.get(sourceElementId) ??
      options.scalarExecutionPositionByElementId?.get(element.id) ??
      options.statementInfoByElementId?.get(sourceElementId)?.statementIndex ??
      options.sourceExecutionPositionByElementId?.get(sourceElementId) ??
      options.sourceExecutionPositionByElementId?.get(element.id) ??
      Number.POSITIVE_INFINITY;
    if (sourceElement) generatedInputs(sourceElement.id, element.id, ancestorElementIdMap);
    const frameLookup = scalarBindingLookupFor(ancestorIterationVariables);
    const lookupBinding = actualReads ? (id: BindingId) => {
      actualReads.read(`binding:${id}`);
      return frameLookup(id);
    } : frameLookup;
    const resolveScalarGeometryProperty = (
      reference: Extract<TypedScalarExpression, { kind: "geometryProperty" }>
    ): ScalarEvaluation => {
      return resolveGeometryPropertyForEvaluation(reference, sourceOrder, lookupBinding);
    };

    if (enabledEntry) {
      if (unavailableModulePrerequisite) {
        if (unavailableModulePrerequisite.failed) failedElementIds.add(element.id);
        if (unavailableModulePrerequisite.excluded) evaluationLimitExcludedElementIds.add(element.id);
        return;
      }
      const applied = materializePropertyBoundElement(element, [enabledEntry], lookupBinding, resolveScalarGeometryProperty,undefined,collectionLookupsForEvaluation(sourceOrder,lookupBinding).lookupLoopMember);
      if (!applied.ok) {
        orderedEnabledValues.set(element.id, false);
        runtimeElementsById.set(element.id, { ...element, enabled: false });
        errors.push(applied.error);
        failedElementIds.add(element.id);
        return;
      }
      const enabled = applied.element.enabled === true;
      orderedEnabledValues.set(element.id, enabled);
      runtimeElementsById.set(element.id, applied.element);
      if (!enabled) return;
      element = applied.element;
    }
    effectiveEnabledIds.add(element.id);
    if(sourceElement){
      const demanded=loopMemberTargetsByTemplate.get(sourceElement.id);
      for(const [bindingId,target] of demanded??[]){
        const owner=elementsById.get(target.binderOwnerElementId);
        const frame=ancestorOccurrencePath.filter(step=>step.templateForGroupId===target.binderOwnerElementId);
        const bindings=ancestorIterationVariables.filter(binding=>binding.bindingId===bindingId);
        if(owner?.type!=="forGroup"||frame.length!==1||bindings.length!==1)continue;
        const binding=bindings[0]!;
        // Geometry/record collections have no scalar override. Never use
        // their presentation ordinal as a scalar value.
        const scalar=binding.scalarValueOverride??(!owner.iterationSource?{
          status:"ok" as const,type:{kind:"number" as const},value:{kind:"number" as const,value:binding.value}
        }:undefined);
        const declared=owner.iterationElementValueType&&dslRequiredValueTypeOf(owner.iterationElementValueType);
        let value:LoopMemberSnapshot|undefined;
        if(declared?.kind==="record"&&declared.identity){
          const receipt=validatedRecordFrames.get(owner.id);
          const record=receipt&&activeIterationRecordValues.get(receipt.binderValueId);
          if(record){
            const explicitNone=options.scalarProgram?.collectionValues?.some(node=>node.valueId===record.valueId&&node.kind==="none")===true;
            value={kind:"record",identity:declared.identity,explicitNone,value:{
              ...record,localBindings:new Map(record.localBindings),
              ...(record.collectionCarrySnapshots?{collectionCarrySnapshots:new Map(record.collectionCarrySnapshots)}:{})
            }};
          }
        }else if(declared?.kind==="point"||declared?.kind==="line"||declared?.kind==="path"){
          const bound=activeGeometryMembersByBinderId.get(bindingId);
          if(explicitNoneGeometryBinders.has(bindingId))value={kind:"geometry",value:null};
          else if(bound){
            // A capture uses the actual current producer and stage. Do not
            // evaluate or replay a missing immutable geometry occurrence here.
            const snapshot=resolveSelectedGeometryValueInput(bound,sourceOrder,lookupBinding,geometryCarryValues,"verified-publication");
            if(snapshot&&snapshot.kind!=="unavailable")value={kind:"geometry",value:structuredClone(snapshot)};
          }
        }else if(scalar)value={kind:"scalar",value:scalar};
        if(!value)continue;
        const snapshots=loopMemberSnapshots.get(element.id)??new Map<BindingId,LoopMemberSnapshot|null>();
        const previous=snapshots.get(bindingId);
        snapshots.set(bindingId,previous===undefined?value:previous&&sameLoopMemberSnapshot(previous,value)?previous:null);
        loopMemberSnapshots.set(element.id,snapshots);
      }
      const leaf=ancestorOccurrencePath.at(-1);
      if(leaf&&moduleDemand?.captureOnlyGenerated(leaf.templateForGroupId,sourceElement.id,leaf.iterationIndex,
        ancestorOccurrencePath,forGroupGeneratedRows,ancestorElementIdMap.get(leaf.templateForGroupId)??leaf.templateForGroupId))return;
    }

    const selectedCoordinate = (inspectionSelector?.ownerKind === "drawableNumeric" ||
      inspectionSelector?.ownerKind === "drawableNumericLiteral") &&
      inspectionSelector.elementId === element.id &&
      inspectionSelector.mode === (linearMutationEnabled ? "ordered" : "ordinary") &&
      acceptsDrawableNumericInspectionKey(element, inspectionSelector.parameterKey) &&
      !sourceElement && !ancestorOccurrencePath.length && inspection?.beginDrawableAttempt(element.id)
      ? inspectionSelector : undefined;
    const selectedProperty=inspectionSelector?.ownerKind==="drawableProperty"&&!duplicatePropertyOwner&&
      inspectionSelector.elementId===element.id&&inspectionSelector.mode===(linearMutationEnabled?"ordered":"ordinary")&&
      acceptsDrawablePropertyInspectionKey(element,inspectionSelector.parameterKey)&&
      !sourceElement&&!ancestorOccurrencePath.length&&inspection?.beginDrawableAttempt(element.id)
      ?inspectionSelector:undefined;
    if (unavailableModulePrerequisite) {
      if (unavailableModulePrerequisite.failed) failedElementIds.add(element.id);
      if (unavailableModulePrerequisite.excluded) evaluationLimitExcludedElementIds.add(element.id);
      return;
    }
    const localVariables = iterationLocalVariables(ancestorIterationVariables);
    // Module arguments are read in this call's scalar environment, before
    // evaluation advances into the callee's body.
    for (const request of parameterRequestsByInstance.get(element.id) ?? []) {
      const selected = geometryInputMaterializer(null, sourceOrder, lookupBinding).materialize(request.target);
      if (selected?.kind === "drawable" && computedGeometry.has(selected.elementId)) {
        moduleParameterOccurrences.set(request.bindingKey, selected.elementId);
      }
    }
    const visibleEntry = !sourceElement ? orderedVisibleEntries.get(element.id) : undefined;
    if (visibleEntry) {
      const result = visibleEntry.expression
        ? evaluateTypedExpression(visibleEntry.expression, {
          lookupBinding,
          lookupGeometryProperty: resolveScalarGeometryProperty
        })
        : visibleEntry.bindingId ? lookupBinding(visibleEntry.bindingId) : undefined;
      orderedVisibilityValues.set(element.id, result?.status === "ok" &&
        result.value.kind === "boolean" && result.value.value);
    }

    let inspectedCoordinate: { frame: ScalarInspectionFrame; value: ScalarEvaluation } | undefined;
    let inspectedLiteral: number | undefined;
    const inspectionErrorCount = selectedCoordinate || selectedProperty ? errors.length : undefined;
    const previousInspectedGeometry = selectedCoordinate || selectedProperty ? computedGeometry.get(element.id) : undefined;
    let propertyObservationCount=0;
    let inspectedProperty:{frame?:ScalarInspectionFrame;value:ScalarEvaluation}|undefined;
    const numericEntriesForElement = numericBindingEntriesByElementId?.get((sourceElement ?? element).id);
    const rawLiteralSlot = selectedCoordinate?.ownerKind === "drawableNumericLiteral"
      ? getParameterValue(element, selectedCoordinate.parameterKey) : undefined;
    const canObserveLiteral = selectedCoordinate?.ownerKind === "drawableNumericLiteral" &&
      typeof rawLiteralSlot === "number" && Number.isFinite(rawLiteralSlot) &&
      !numericEntriesForElement?.some(entry => entry.parameterKey === selectedCoordinate.parameterKey) &&
      inspection?.canObserveLiteral();

    let rangeRead: string | undefined;
    if (numericEntriesForElement?.length && !hasFailedGeometryPrerequisite((sourceElement ?? element).id)) {
      const numericSourceId = (sourceElement ?? element).id;
      const numericSourceOrder = options.scalarExecutionPositionByElementId?.get(numericSourceId) ??
        options.scalarExecutionPositionByElementId?.get(element.id) ??
        options.statementInfoByElementId?.get(numericSourceId)?.statementIndex ??
        options.sourceExecutionPositionByElementId?.get(element.id);
      // Generic record fields belong only to this numeric consumer's active
      // iteration chain, never to the shared declaration/recipe lookup.
      const numericLookupBinding = (bindingId: BindingId): ScalarEvaluation => {
        for (let index = ancestorIterationVariables.length - 1; index >= 0; index--) {
          const projected = ancestorIterationVariables[index]?.numericRecordFields?.get(bindingId);
          if (projected !== undefined) return projected;
        }
        return lookupBinding(bindingId);
      };
      const applyNumeric = () => materializeRuntimeNumeric(
        element,
        numericEntriesForElement,
        numericLookupBinding,
        resolveScalarGeometryProperty,
        numericSourceOrder === undefined
          ? undefined
          : (target) => resolveGeometryTargetForEvaluation(
              target,
              numericSourceOrder,
              lookupBinding
            ),
        numericSourceOrder === undefined || !scalarBindingResolver?.resolveOptionalMember
          ? undefined
          : (target, type) => scalarBindingResolver.resolveOptionalMember!(target, type, numericSourceOrder),
        runtimeElements,
        collectionLookupsForEvaluation(numericSourceOrder ?? sourceOrder, lookupBinding),
        sourceElement,
        geometryRuntime.serviceGeometryDemand,
        selectedCoordinate?.ownerKind === "drawableNumeric" && inspection ? {
          frame: (entry, node) => entry.parameterKey === selectedCoordinate.parameterKey
            ? inspection.frame({ elementId: element.id, parameterKey: entry.parameterKey }, node)
            : undefined,
          applied: (frame, value) => { inspectedCoordinate = { frame, value }; }
        } : undefined
      );
      // The numeric slots consume the selected range controls before expansion.
      // Keep that invocation as an input to both the loop and its binders.
      if (actualReads && isForGroupElement(element) && !element.iterationSourceValueId) {
        rangeRead = `local:${actualReads.frame()}`;
        actualReads.read(rangeRead);
      }
      const materialized = actualReads && rangeRead ? actualReads.within(rangeRead, applyNumeric) : applyNumeric();
      if (!materialized.ok) {
        errors.push(...materialized.errors);
        if(isForGroupElement(element))recordScopedGeneratedLoop(element,sourceElement??element,ancestorElementIdMap,"failed",ancestorOccurrencePath);
        return;
      }
      element = materialized.element;
      runtimeElementsById.set(element.id, element);
    }

    if (isConditionalGroupElement(element)) {
      // Bound typed conditions live on the template statement/element, not
      // on a forGroup-generated clone's own synthetic id - look up by the
      // template id (sourceElement) exactly like bound properties below, so
      // a conditionalGroup written inside a forGroup template resolves the
      // same active branch on every generated iteration.
      const typedCondition = conditionalGroupConditionsByElementId?.get((sourceElement ?? element).id);
      const resolvedTypedCondition = typedCondition
        ? resolveConditionalGroupCondition(
            typedCondition,
            scalarEnvironmentForEvaluation(sourceOrder, lookupBinding),
            geometryRuntime.serviceGeometryDemand
          )
        : undefined;
      if (resolvedTypedCondition) conditionEvaluationTraces.set(element.id, resolvedTypedCondition.trace);
      if (conditionRequest && conditionFrame && localLoopRequest && resolvedTypedCondition && typedCondition &&
          sourceElement?.id === conditionRequest.elementId && element.parentGroupId === conditionFrame.runtimeOwner &&
          ancestorOccurrencePath.length === conditionFrame.depth &&
          ancestorOccurrencePath.at(-1)?.templateForGroupId === localLoopRequest.ownerElementId) {
        const ordinal = ancestorOccurrencePath.at(-1)!.iterationIndex;
        const nodes = conditionRequest.targetPath.length + 1;
        const budget = conditionFrame.budget();
        const fits = !!budget && nodes <= budget.nodes;
        const selected = conditionReceipt ? undefined :
          readDslLocalLoopCondition(typedCondition, conditionRequest, resolvedTypedCondition.trace);
        conditionReceipt = {
          ordinal, nodes: fits ? nodes : 0,
          result: !fits && selected?.kind === "success" ? "budget" : selected
        };
      }
      const activeBranch = resolvedTypedCondition
        ? resolvedTypedCondition.activeBranch
        : (() => {
            const conditionValue = numericError(
              element,
              element.condition,
              computedGeometry,
              runtimeElementsById,
              errors,
              localVariables.localVariableValues,
              localVariables.localVariableNames,
              disabledByGroupId,
              runtimeElements
            );
            return conditionValue === undefined ? null : conditionValue === 0 ? "else" : "then";
          })();
      conditionalGroupStates.set(element.id, activeBranch);
      const templateId = (sourceElement ?? element).id;
      const ownerStatementId = options.moduleConditionalOwnerStatementIdByElementId?.get(templateId) ??
        options.conditionalOwnerStatementIdByElementId?.get(templateId);
      // A module conditional may guard geometry-only output and therefore have
      // no scalar version in the linear mutation graph. Its branch state still
      // controls descendant evaluation, but it has no mutation frame to
      // register.
      if (linearMutationResolver && ownerStatementId && knownConditionalMutationOwnerIds.has(ownerStatementId)) {
        linearMutationResolver.registerConditionalResult(ownerStatementId, activeBranch);
      }
      return;
    }

    if (isForGroupElement(element)) {
      // Keep the narrowed container identity stable even though the common
      // property/geometry materialization path may replace `element` above.
      const forGroupElement = element;
      const min = numericError(
        element,
        element.min,
        computedGeometry,
        runtimeElementsById,
        errors,
        localVariables.localVariableValues,
        localVariables.localVariableNames,
        disabledByGroupId,
        runtimeElements
      );
      const max = numericError(
        element,
        element.max,
        computedGeometry,
        runtimeElementsById,
        errors,
        localVariables.localVariableValues,
        localVariables.localVariableNames,
        disabledByGroupId,
        runtimeElements
      );
      const step = numericError(
        element,
        element.step,
        computedGeometry,
        runtimeElementsById,
        errors,
        localVariables.localVariableValues,
        localVariables.localVariableNames,
        disabledByGroupId,
        runtimeElements
      );
      let iterationValues: readonly number[];
      const mutationOwner = options.forGroupMutationOwnerByElementId?.get((sourceElement ?? element).id);
      const moduleMutationOwner = options.moduleForGroupExecutionOwnerByElementId?.get((sourceElement ?? element).id);
      const iterationBindingId = mutationOwner?.iterationBindingId ?? moduleMutationOwner?.iterationBindingId ??
        `binding:iteration:${(sourceElement ?? element).id}`;

      // Member resolution runs ahead of the frames. Its reads belong to
      // the selected binder (or projected field), never to the loop size.
      const memberReads: Map<string, string>[] = [];
      const resolveMember = <T>(index: number, binding: string, evaluate: () => T) =>
        actualReads ? actualReads.member(memberReads[index] ??= new Map(), binding, evaluate) : evaluate();
      let iterationValueOverrides: readonly ScalarEvaluation[] | undefined;
      let iterationRecordFieldOverrides: readonly ReadonlyMap<BindingId, ScalarEvaluation>[] | undefined;
      let actualRecordFrame:RecordIterationFrameReceipt|null=null;
      let selectedRecordSnapshot:import("../scalars/declarationEvaluator").ScalarProgramCollectionSnapshot|undefined;
      let readOptionalRecordFields: ((index: number) => ReadonlyMap<BindingId, ScalarEvaluation>) | undefined;
      let iterationGeometryMembersForLoop: readonly (Exclude<GeometryInputTarget, { kind: "collectionIndex" | "collectionValue" | "geometryValueMap" }> | undefined)[] | undefined;
      let optionalGeometryMembersForLoop: import("@nuinuicad/nui-language").OptionalGeometryIterationSource | undefined;
      const hasGeometryMembers = () => iterationGeometryMembersForLoop !== undefined || optionalGeometryMembersForLoop !== undefined;
      const geometryMemberAt = (index: number) => {
        if (!optionalGeometryMembersForLoop) return iterationGeometryMembersForLoop?.[index];
        const member = optionalIterationMemberAt(optionalGeometryMembersForLoop, index);
        return member?.kind === "some" ? member.target : undefined;
      };
      const geometryMemberIsExplicitNone = (index: number) => optionalGeometryMembersForLoop !== undefined &&
        optionalIterationMemberAt(optionalGeometryMembersForLoop, index)?.kind === "none";
      if (forGroupElement.iterationSource && forGroupElement.iterationSourceValueId && forGroupElement.iterationElementValueType) {
        const sourceOrder = options.scalarExecutionPositionByElementId?.get((sourceElement ?? element).id) ??
          options.statementInfoByElementId?.get((sourceElement ?? element).id)?.statementIndex ?? 0;
        const iterationType = forGroupElement.iterationElementValueType;
        const optionalGeometry = options.optionalGeometryIterationSources?.get(forGroupElement.iterationSourceValueId);
        const preparedOptional = iterationType.kind === "optional" && optionalGeometry?.geometryType === iterationType.valueType.kind
          ? optionalGeometry : undefined;
        const frameOwnerId=(sourceElement??forGroupElement).id;
        const validatedFrame=validatedRecordFrames.get(frameOwnerId);
        const selectedSource=validatedFrame?.selectedLeaves;
        if(selectedSource)selectedRecordSnapshot=scalarBindingResolver?.selectRecordIterationSource?.(forGroupElement.iterationSourceValueId,sourceOrder);
        const selectedLeaf=selectedSource?.find(leaf=>leaf.literalValueId===selectedRecordSnapshot?.valueId);
        const length = selectedSource ? selectedLeaf?.memberValueIds.length :
          preparedOptional?.members.length ?? scalarBindingResolver?.resolveCollectionLength?.(forGroupElement.iterationSourceValueId, sourceOrder) ??
          scalarBindingResolver?.resolveGeometryCollectionLength?.(forGroupElement.iterationSourceValueId, sourceOrder);
        if (length === undefined || length < 0 || !Number.isInteger(length) ||
          (forGroupElement.iterationElementType && !scalarBindingResolver?.resolveCollectionIndex)) {
          errors.push({
            elementId: element.id,
            elementName: element.name,
            missingDependencyId: forGroupElement.iterationSourceValueId,
            missingDependencyName: forGroupElement.iterationSource,
            message: `${element.name} の collection iteration source を評価できません。`
          });
          recordScopedGeneratedLoop(element,sourceElement??element,ancestorElementIdMap,"failed",ancestorOccurrencePath);
          return;
        }
        iterationValues = Array.from({ length }, (_, index) => index);
        if (forGroupElement.iterationElementType) {
          iterationValueOverrides = iterationValues.map((index) => resolveMember(index, iterationBindingId, () =>
            scalarBindingResolver!.resolveCollectionIndex!(
              forGroupElement.iterationSourceValueId!,
              index,
              forGroupElement.iterationElementType!,
              length,
              forGroupElement.iterationSourceOrder ?? sourceOrder - 1,
              sourceOrder
            )
          ));
        }
        const collections = options.scalarProgram?.collectionValues;
        const collection = collections?.find((candidate) =>
          candidate.valueId === forGroupElement.iterationSourceValueId
        );
        const resolveCollectionRecordField = scalarBindingResolver?.resolveCollectionRecordField;
        const recordProjection = forGroupElement.iterationRecordProjection;
        const moduleRecordSource = recordProjection && options.bindingVersions?.moduleRecordIterationAuthority?.find(authority => {
          if (authority.elementId !== element.id || authority.typeIdentity !== recordProjection.typeIdentity) return false;
          const parameter = collections?.find(candidate => candidate.valueId === authority.parameterValueId);
          return parameter?.kind === "alias" && parameter.targetValueId === authority.callerSourceValueId &&
            (collection?.valueId === parameter.valueId ||
              (!forGroupElement.carries?.length && !recordProjection.optionalMemberValueIds &&
                collection?.valueId === directNumericRecordIterationValueIdFor(authority.callerSourceValueId)));
        });
        const moduleRecordValueId = moduleRecordSource
          ? (collection?.valueId === moduleRecordSource.parameterValueId ? moduleRecordSource.callerSourceValueId : collection?.valueId)
          : undefined;
        const recordCollection = moduleRecordValueId
          ? collections?.find(candidate => candidate.valueId === moduleRecordValueId)
          : collection;
        const requiresCanonicalFrame=requiredRecordFrameOwners.has(frameOwnerId)||!!forGroupElement.recordIterationFrame;
        if(requiresCanonicalFrame){
          const derived=validatedRecordFrames.get(frameOwnerId);
          if(!foreignRecordAuthority&&!invalidRecordFrameOwners.has(frameOwnerId)&&derived){
            if(derived.selectedLeaves&&selectedLeaf&&selectedLeaf.memberValueIds.length===length)
              actualRecordFrame={...derived,...selectedLeaf};
            else if(!derived.selectedLeaves&&derived.memberValueIds.length===length)actualRecordFrame=derived;
          }
          if(!actualRecordFrame){
            if(!foreignRecordAuthority&&!invalidRecordFrameOwners.has(frameOwnerId))errors.push(geometryError(element,"Record反復の参照元を確認できません。"));
            recordScopedGeneratedLoop(element,sourceElement??element,ancestorElementIdMap,"failed",ancestorOccurrencePath);
            return;
          }
        }
        const frameMembers=actualRecordFrame?.memberValueIds;
        const optionalIds = requiresCanonicalFrame?(iterationType.kind==="optional"?frameMembers:undefined):recordProjection?.optionalMemberValueIds;
        if (recordProjection && optionalIds && optionalIds.length === length) {
          readOptionalRecordFields = index => new Map(recordProjection.fields.map(field => {
            const memberValueId = optionalIds[index];
            const optionalType = field.type;
            const result = resolveMember(index, field.bindingId, () => memberValueId && optionalType.kind === "optional" && optionalType.valueType.kind === "number"
              ? scalarBindingResolver?.resolveOptionalMember?.({
                kind: "recordField", collectionValueId: memberValueId, collectionLength: 1,
                targetSourceOrder: forGroupElement.iterationSourceOrder ?? sourceOrder - 1,
                field: { ...field, type: optionalType.valueType }
              }, optionalType, sourceOrder) : undefined);
            return [field.bindingId, result ?? unavailableScalarBinding()];
          }));
        } else if(actualRecordFrame&&recordProjection&&resolveCollectionRecordField&&
            (actualRecordFrame.selectedLeaves||recordCollection?.kind==="alias")){
          iterationRecordFieldOverrides=actualRecordFrame.memberValueIds.map((member,index)=>new Map(recordProjection.fields.map(field=>[
            field.bindingId,resolveMember(index,field.bindingId,()=>resolveCollectionRecordField(member,0,field,sourceOrder,selectedRecordSnapshot))] as const)));
        } else if ((!requiresCanonicalFrame||actualRecordFrame)&&recordCollection?.kind === "literal" && resolveCollectionRecordField) {
          const recordMembers = iterationValues.map((index) => {
            const member = recordCollection.members[index];
            if(recordProjection&&actualRecordFrame&&member?.kind==="recordReference")return new Map(recordProjection.fields.map(field=>[field.bindingId,resolveMember(index,field.bindingId,()=>resolveCollectionRecordField(forGroupElement.iterationSourceValueId!,index,field,sourceOrder))] as const));
            if (!member || member.kind !== "record") return new Map<BindingId, ScalarEvaluation>();
            if (moduleRecordValueId && recordProjection) {
              return new Map(recordProjection.fields.map(field => [field.bindingId, resolveMember(index, field.bindingId, () => resolveCollectionRecordField(
                moduleRecordValueId, index, field, sourceOrder
              ))] as const));
            }
            return new Map(member.fields.map((field) => {
              const binding = moduleRecordCollectionBinderFieldIdForPath(
                [],
                `binding:iteration:${element.id}`,
                field.fieldPath ?? [{ recordStatementId: field.recordStatementId, fieldIndex: field.fieldIndex }]
              );
              return [binding, resolveMember(index, binding, () => resolveCollectionRecordField(
                forGroupElement.iterationSourceValueId!, index, field, sourceOrder
              ))] as const;
            }));
          });
          if (recordMembers.some((fields) => fields.size > 0)) iterationRecordFieldOverrides = recordMembers;
        }
        // Carry collections publish the selected generation into the current runtime map.
        const geometryCollectionNode = geometryCollectionNodesByValueId.get(forGroupElement.iterationSourceValueId);
        optionalGeometryMembersForLoop = preparedOptional;
        const iterationGeometryMembers = !preparedOptional && geometryCollectionNode ? iterationValues.map((index) => resolveMember(index, iterationBindingId, () => {
            const target = resolveGeometryCollectionMemberForNode(
              geometryCollectionNode,
              index,
              (currentSourceOrder) => ({
                lookupBinding: (bindingId) => scalarBindingResolver?.resolveBinding(bindingId) ?? unavailableScalarBinding(),
                lookupGeometryProperty: (reference) => resolveGeometryPropertyForEvaluation(reference, currentSourceOrder),
                lookupGeometryTarget: (target) => resolveGeometryTargetForEvaluation(target, currentSourceOrder),
                ...collectionLookupsForEvaluation(currentSourceOrder,lookupBinding)
              }),
              {
                resolveSourceCollectionNode: (valueId) => geometryCollectionNodesByValueId.get(valueId),
                materializeGeometryValueMap: (target) => {
                  const mapped = materializeGeometryValueMapTarget(target, sourceOrder, false, lookupBinding);
                  return computedGeometryValues.has(geometryValueOccurrenceKey(mapped.occurrence)) ? mapped : undefined;
                }
              }
            );
            if (target?.kind === "geometryValue" && selectedGeometryCollectionBindings(target)?.size) {
              const selected = geometryInputMaterializer(null, sourceOrder, lookupBinding).materialize(target);
              return selected?.kind === "geometryValue" && computedGeometryValues.has(geometryValueOccurrenceKey(selected.occurrence))
                ? selected : undefined;
            }
            if (target?.kind !== "geometryValueMap") return target;
            const materialized = materializeGeometryValueMapTarget(target, sourceOrder, false, lookupBinding);
            return computedGeometryValues.has(geometryValueOccurrenceKey(materialized.occurrence))
              ? materialized
              : undefined;
          }))
          : undefined;
        if (iterationGeometryMembers) {
          iterationGeometryMembersForLoop = iterationGeometryMembers;
        }
      } else {
        if (min === undefined || max === undefined || step === undefined) {
          recordScopedGeneratedLoop(element,sourceElement??element,ancestorElementIdMap,"failed",ancestorOccurrencePath);
          return;
        }
        const range = forGroupRangeValues(min, max, step);
        if ("error" in range) {
          forGroupRangeError(element, range.error);
          recordScopedGeneratedLoop(element,sourceElement??element,ancestorElementIdMap,0,ancestorOccurrencePath);
          return;
        }
        iterationValues = range.values;
      }
      const sourceForGroup = sourceElement ?? element;
      let enclosingOccurrenceCount = 1;
      let parentGroupId = sourceForGroup.parentGroupId;
      while (parentGroupId) {
        const parent = elementsById.get(parentGroupId);
        if (!parent) break;
        if (isForGroupElement(parent)) {
          enclosingOccurrenceCount *= forGroupExpectedOccurrenceCountByTemplateId.get(parent.id) ?? 1;
        }
        parentGroupId = parent.parentGroupId;
      }
      const expectedOccurrenceCount = enclosingOccurrenceCount * iterationValues.length;
      forGroupExpectedOccurrenceCountByTemplateId.set(sourceForGroup.id, expectedOccurrenceCount);
      const ownedTemplates=forGroupOwnedTemplateElements(elements, sourceForGroup.id);
      for (const templateElement of ownedTemplates) {
        forGroupExpectedOccurrenceCountByTemplateId.set(templateElement.id, expectedOccurrenceCount);
      }
      recordScopedGeneratedLoop(element,sourceForGroup,ancestorElementIdMap,iterationValues.length,ancestorOccurrencePath,ownedTemplates);

      // Resolve frame-local guards using the already prepared actual
      // iteration values, not a reconstruction of the loop range. Their
      // external prerequisites join the same document demand before entering
      // the existing generated-body scheduler.
      const carryRuntimeOwner=element.id;
      if(moduleDemand&&(moduleDemand.isSparseTemplate(sourceForGroup.id)||moduleDemand.hasOrdinaryCarryPhases(sourceForGroup.id))&&ancestorOccurrencePath.length){
        const parent=ancestorOccurrencePath.at(-1)!;
        const parentOwner=ancestorElementIdMap.get(parent.templateForGroupId)??parent.templateForGroupId;
        if(moduleDemand.registerCarryFrames(carryRuntimeOwner,iterationValues.length,sourceForGroup.id,{owner:parentOwner,ordinal:parent.iterationIndex})){
          nestedCarryReplayRequested=true;deferredCarryOwners.add(element.id);return;
        }
      }
      if(moduleDemand){
        let registered=(moduleDemand.isSparseTemplate(sourceForGroup.id)||moduleDemand.hasOrdinaryCarryPhases(sourceForGroup.id))&&!ancestorOccurrencePath.length&&moduleDemand.registerCarryFrames(carryRuntimeOwner,iterationValues.length,sourceForGroup.id);
        if(registered)refreshModuleDemand();
        let changed=true;
        while(changed){
          changed=registered;registered=false;
          for(const selector of moduleDemand.pendingSeedIndices(carryRuntimeOwner)){
            const value=evaluateOccurrenceIndexForEvaluation(selector.expression,sourceOrder,scalarBindingLookupFor(ancestorIterationVariables));
            if(value.status==="ok"&&value.value.kind==="number"&&moduleDemand.recordFrameIndex(carryRuntimeOwner,-1,selector,value.value.value))changed=true;
          }
          for(const controller of moduleDemand.pendingSeedControllers(carryRuntimeOwner)){
            if(!controller.expression||conditionalBranchSelections.has(controller.controllerId))continue;
            const value=evaluateOccurrenceIndexForEvaluation(controller.expression,sourceOrder,scalarBindingLookupFor(ancestorIterationVariables));
            const branch=value.status==="ok"?typedDependencyScalarControllerBranch(value,controller.branches):undefined;
            if(branch&&moduleDemand.recordFrameSelection(carryRuntimeOwner,-1,controller.controllerId,branch))changed=true;
          }
          for(const [ordinal,selectors] of moduleDemand.pendingFrameIndices(carryRuntimeOwner)??[]){
            const value=iterationValues[ordinal];if(value===undefined)continue;
            const override=iterationValueOverrides?.[ordinal];
            const lookup=(id:BindingId):ScalarEvaluation=>id===iterationBindingId?override??{status:"ok",type:{kind:"number"},value:{kind:"number",value}}:scalarBindingLookupFor(ancestorIterationVariables)(id);
            for(const selector of selectors){
              if(moduleDemand.requiresActualCarryFrame(carryRuntimeOwner))continue;
              const result=evaluateOccurrenceIndexForEvaluation(selector.expression,sourceOrder,lookup);
              if(result.status==="ok"&&result.value.kind==="number"&&moduleDemand.recordFrameIndex(carryRuntimeOwner,ordinal,selector,result.value.value))changed=true;
            }
          }
          for(const [ordinal,controllers] of moduleDemand.pendingFrameControllers(carryRuntimeOwner)??[]){
            const value=iterationValues[ordinal];
            if(value===undefined)continue;
            const override=iterationValueOverrides?.[ordinal];
            const lookup=(id:BindingId):ScalarEvaluation=>id===iterationBindingId?
              override??{status:"ok",type:{kind:"number"},value:{kind:"number",value}}:scalarBindingLookupFor(ancestorIterationVariables)(id);
            for(const controller of controllers){
              // Recurrence guards see the incoming carry snapshot of their
              // specific frame, never a previously retired frame's value.
              if(!controller.expression||moduleDemand.requiresActualCarryFrame(carryRuntimeOwner))continue;
              const evaluation=evaluateOccurrenceIndexForEvaluation(controller.expression,sourceOrder,lookup);
              if(evaluation.status!=="ok")continue;
              const branch=typedDependencyScalarControllerBranch(evaluation,controller.branches);
              if(branch&&moduleDemand.recordFrameSelection(carryRuntimeOwner,ordinal,controller.controllerId,branch))changed=true;
            }
          }
          if(changed){
            if(ancestorOccurrencePath.length){nestedCarryReplayRequested=true;deferredCarryOwners.add(element.id);return;}
            refreshModuleDemand();
            const rank=typedDependencyEndpointRankById.get(`element:${sourceForGroup.id}`);
            linearMutationResolver?.advanceTo({kind:"beforeStatement",sourceOrder,
              dependencyExecutionPosition:dependencyExecutionPositionForSourceOrder(sourceOrder,rank)},
              dependencyReadyVersionIdsForSourceOrder(sourceOrder),dependencyScheduledPrerequisiteVersionIdsByVersionId);
          }
        }
      }
      if(moduleDemand&&!ancestorOccurrencePath.length){
        const prereq=moduleDemand.carrySeedPrerequisites(carryRuntimeOwner);
        const earlier=pendingElements.filter(candidate=>prereq.has(candidate.id)&&moduleDemand.allowsElement(candidate.id));
        if(earlier.length){
          const ids=new Set(earlier.map(candidate=>candidate.id));
          const remainder=pendingElements.filter(candidate=>!ids.has(candidate.id));
          pendingElements.splice(0,pendingElements.length,...earlier,element,...remainder);
          deferredCarryOwners.add(element.id);return;
        }
      }

      const moduleWholeRecord = options.bindingVersions?.moduleLocalOptionalRecordIterations?.find(authority => {
        const origin = options.moduleMaterialization?.originByRuntimeElementId.get(sourceForGroup.id);
        const instancePath = origin?.runtimeInstancePath ?? origin?.instancePath;
        const sourcePositions = options.scalarProgram?.collectionValues?.find(value => value.valueId === authority.sourceValueId);
        return origin?.kind === "moduleBody" && instancePath?.length === 1 &&
          authority.instancePath.length === 1 && authority.instancePath[0] === instancePath[0] &&
          authority.authoredLoopId === origin.sourceStatementId && authority.definitionId === origin.moduleDefinitionStatementId &&
          authority.sourceValueId === moduleCollectionValueIdFor(instancePath, authority.sourceStatementId) &&
          authority.aliasValueId === recordValueCollectionIdFor(instancePath, authority.aliasStatementId) &&
          authority.elementId === sourceForGroup.id && sourceForGroup.id === element.id &&
          authority.ownerId === moduleMutationOwner?.ownerStatementId && authority.iterationBindingId === iterationBindingId &&
          authority.sourceValueId === forGroupElement.iterationSourceValueId &&
          authority.source === forGroupElement.iterationSource && authority.sourceOrder === forGroupElement.iterationSourceOrder &&
          forGroupElement.iterationElementValueType?.kind === "optional" &&
          forGroupElement.iterationElementValueType.valueType.kind === "record" &&
          forGroupElement.iterationElementValueType.valueType.identity === authority.typeIdentity &&
          authority.memberValueIds.length === iterationValues.length &&
          sourcePositions?.kind === "literal" && sourcePositions.members.length === iterationValues.length &&
          sourcePositions.members.every((position, ordinal) =>
            position.kind === "literal" && position.type.kind === "number" &&
            position.value.kind === "number" && position.value.value === ordinal);
      });
      const rootWholeRecord = !sourceForGroup.parentGroupId && sourceForGroup.id === element.id &&
        !ancestorOccurrencePath.length && !moduleMutationOwner && options.bindingVersions?.rootOptionalRecordIterations?.find(authority => {
          const collections = options.scalarProgram?.collectionValues ?? [];
          const sourcePositions = collections.find(node => node.valueId === authority.sourceValueId);
          const use = forGroupElement.rootOptionalRecordUse;
          if (!use || use.aliasStatementId !== authority.aliasStatementId ||
              use.explicitNoneOrdinals.length !== authority.explicitNoneOrdinals.length ||
              use.explicitNoneOrdinals.some((ordinal, index) => ordinal !== authority.explicitNoneOrdinals[index])) return false;
          const actualAliases = new Set(collections.flatMap(node =>
            node.kind === "alias" && node.targetValueId === authority.aliasValueId ? [node.valueId] : []
          ));
          const actualUses = collections.flatMap(node => node.kind === "coalesce" && actualAliases.has(node.leftValueId)
            ? [{ valueId: node.valueId, leftValueId: node.leftValueId }] : []);
          if (!actualUses.length || actualUses.length !== use.coalesceUses.length ||
              actualUses.length !== actualAliases.size || actualUses.some((actual, index) =>
                actual.leftValueId !== `${actual.valueId}:left` || actual.valueId !== use.coalesceUses[index]!.valueId ||
                actual.leftValueId !== use.coalesceUses[index]!.leftValueId)) return false;
          return authority.elementId === sourceForGroup.id && authority.ownerId === sourceForGroup.id &&
            authority.aliasScopeId === `for:${sourceForGroup.id}` &&
            authority.iterationBindingId === iterationBindingId && iterationBindingId === `binding:iteration:${sourceForGroup.id}` &&
            (!mutationOwner || (mutationOwner.scopeId === authority.aliasScopeId &&
              mutationOwner.ownerStatementId === authority.ownerId)) &&
            authority.sourceStatementId === authority.sourceValueId &&
            authority.sourceValueId === forGroupElement.iterationSourceValueId &&
            authority.source === forGroupElement.iterationSource && authority.sourceOrder === forGroupElement.iterationSourceOrder &&
            authority.aliasValueId === rootIterationRecordAliasValueId(authority.ownerId, authority.aliasStatementId) &&
            forGroupElement.iterationElementValueType?.kind === "optional" &&
            forGroupElement.iterationElementValueType.valueType.kind === "record" &&
            forGroupElement.iterationElementValueType.valueType.identity === authority.typeIdentity &&
            authority.memberValueIds.length === iterationValues.length &&
            sourcePositions?.kind === "literal" && sourcePositions.members.length === iterationValues.length &&
            sourcePositions.members.every((position, ordinal) =>
              position.kind === "literal" && position.type.kind === "number" && position.value.kind === "number" &&
              position.value.value === ordinal);
        });
      const legacyWholeRecord = moduleWholeRecord ?? (rootWholeRecord || undefined);
      const nodes = new Map(options.scalarProgram?.collectionValues?.map(node=>[node.valueId,node]));
      const canonicalMembers=actualRecordFrame?.memberValueIds;
      const canonicalAliasId=actualRecordFrame?.binderValueId;
      const legacyMembers = legacyWholeRecord && (() => {
        return legacyWholeRecord.memberValueIds.map((memberId, ordinal) => {
          const statementId = inlineRecordCollectionMemberId(legacyWholeRecord.sourceStatementId, 0, ordinal);
          if (memberId !== recordValueCollectionIdFor(moduleWholeRecord?.instancePath ?? [], statementId)) return undefined;
          const member = nodes.get(memberId);
          if (rootWholeRecord && (member?.kind === "none") !== rootWholeRecord.explicitNoneOrdinals.includes(ordinal)) return undefined;
          const seedId = `${memberId}:constructor-seed`;
          const seed = nodes.get(seedId);
          if (member?.kind === "none") return seed === undefined ? memberId : undefined;
          if (member?.kind !== "recordMap" || member.sourceValueId !== seedId ||
              member.sourceTypeIdentity !== legacyWholeRecord.typeIdentity || member.resultTypeIdentity !== legacyWholeRecord.typeIdentity ||
              member.binderFields.length !== 0 || seed?.kind !== "literal" || seed.members.length !== 1) return undefined;
          const record = seed.members[0];
          return record?.kind === "record" && record.typeIdentity === legacyWholeRecord.typeIdentity &&
            record.fields.length === 0 ? memberId : undefined;
        });
      })();
      const wholeRecordAliasId = canonicalAliasId ?? legacyWholeRecord?.aliasValueId;
      const wholeRecordMembers = canonicalMembers ?? legacyMembers;
      const rangeBindings = rangeRead ? new Map([[`binding:${iterationBindingId}`, rangeRead]]) : undefined;
      const installIterationBindings = (ordinal: number): void => {
        actualReads?.bindMembers(rangeBindings ?? memberReads[ordinal]);
        if (!wholeRecordAliasId) return;
        activeIterationRecordValues.delete(wholeRecordAliasId);
        const member = wholeRecordMembers?.[ordinal];
        if (member !== undefined) activeIterationRecordValues.set(wholeRecordAliasId,{
          valueId:member,localBindings:selectedRecordSnapshot?.localBindings??new Map(),
          collectionCarrySnapshots:selectedRecordSnapshot?.collectionCarrySnapshots
        });
      };
      const withIterationRecord = <T>(run: () => T): T => {
        try { return run(); }
        finally { if (wholeRecordAliasId) activeIterationRecordValues.delete(wholeRecordAliasId); }
      };
      const immutableForGroupPlan = options.bindingVersions?.immutableForGroups?.get(
        mutationOwner?.ownerStatementId ?? (sourceElement ?? element).id
      );
      if (immutableForGroupPlan?.geometryCarries?.length || immutableForGroupPlan?.geometryCollectionCarries?.length)
        actualReads?.geometryCarryOwners.add(carryRuntimeOwner);
      const selectGeometryCarryTarget = (
        plan: import("@nuinuicad/nui-language").ImmutableGeometryCarryTargetPlan,
        sourceOrder: number,
        incomingBindings: ReadonlyMap<BindingId, ScalarEvaluation>
      ): Exclude<import("@nuinuicad/nui-language").ImmutableGeometryCarryTargetPlan, { kind: "if" | "match" }> | undefined => {
        const incomingLookup = (bindingId: BindingId) => {
          actualReads?.read(`binding:${bindingId}`);
          return incomingBindings.get(bindingId) ?? lookupBinding(bindingId);
        };
        if (plan.kind === "if") {
          const condition = evaluateTypedExpression(plan.condition, {
            lookupBinding: incomingLookup,
            lookupGeometryProperty: (reference) => resolveGeometryPropertyForEvaluation(reference, sourceOrder, incomingLookup),
            lookupGeometryTarget: (target) => resolveGeometryTargetForEvaluation(target, sourceOrder, incomingLookup)
          });
          if (condition.status !== "ok" || condition.value.kind !== "boolean") return undefined;
          return selectGeometryCarryTarget(condition.value.value ? plan.thenTarget : plan.elseTarget, sourceOrder, incomingBindings);
        }
        if (plan.kind === "match") {
          const scrutinee = evaluateTypedExpression(plan.scrutinee, {
            lookupBinding: incomingLookup,
            lookupGeometryProperty: (reference) => resolveGeometryPropertyForEvaluation(reference, sourceOrder, incomingLookup),
            lookupGeometryTarget: (target) => resolveGeometryTargetForEvaluation(target, sourceOrder, incomingLookup)
          });
          if (scrutinee.status !== "ok") return undefined;
          const label = scrutinee.value.kind === "choice"
            ? scrutinee.value.value
            : scrutinee.value.kind === "none" ? "none" : "some";
          const arm = plan.arms.find((candidate) => candidate.label === label);
          return arm ? selectGeometryCarryTarget(arm.target, sourceOrder, incomingBindings) : undefined;
        }
        return plan;
      };
      const initializeGeometryCarries = () => {
        const seeds = actualReads && new Map<string, string>();
        for (const carry of immutableForGroupPlan?.geometryCarries ?? []) {
          if(moduleDemand&&!moduleDemand.allowsCarrySeed(carryRuntimeOwner,carry.bindingId)){geometryCarryValues.delete(carry.bindingId);continue;}
          const evaluate = () => resolveGeometryTargetForEvaluation(
            carry.initializerTarget,
            sourceOrder,
            lookupBinding,
            geometryCarryValues,
            "immutable-carry-snapshot"
          );
          const initial = actualReads ? actualReads.carry(carry.bindingId, seeds!, evaluate) : evaluate();
          if (initial && initial.kind !== "unavailable") geometryCarryValues.set(carry.bindingId, initial);
          else geometryCarryValues.delete(carry.bindingId);
        }
        actualReads?.commitCarries(seeds!);
      };
      const captureGeometryCollectionTarget = (
        target: Exclude<GeometryInputTarget, { kind: "collectionIndex" | "collectionValue" }>,
        nodes: ReadonlyMap<string, import("../types/geometry").GeometryInputCollectionNode>,
        lookupBinding: (bindingId: BindingId) => ScalarEvaluation,
        seen: ReadonlySet<string> = new Set()
      ): typeof target | undefined => {
        lookupBinding = withGeometryCollectionMatchBindings(lookupBinding,selectedGeometryCollectionBindings(target));
        if (target.kind === "drawable") {
          const exact = activeForGroupElementIdMap.get(target.elementId);
          if (exact) return { ...target, elementId: exact };
          return target;
        }
        if (target.kind !== "geometryValue" || target.pointKey || target.stagePath?.some(prefix => prefix !== "final")) return target;
        const key = geometryValueOccurrenceKey(target.occurrence);
        const entry = lazyFrameGeometryValues.get(key);
        if (entry?.construction.kind === "coordinate") {
          // Freeze each member's outcome in its producer frame. An invalid
          // coordinate is retained as a failed slot, not a failed carry.
          const order = entry.sourceExecutionPosition ?? entry.executionPosition;
          const x = evaluateOccurrenceIndexForEvaluation(entry.construction.x, order, lookupBinding);
          const y = x.status === "ok" ? evaluateOccurrenceIndexForEvaluation(entry.construction.y, order, lookupBinding) : x;
          return x.status === "ok" && x.value.kind === "number" &&
            y.status === "ok" && y.value.kind === "number"
            ? { kind: "coordinate", anchor: { mode: "coordinate", x: x.value.value, y: y.value.value } }
            : { kind: "capturedUnavailable", geometryType: "point", issueCode: x.status === "error" ? x.issueCode : y.status === "error" ? y.issueCode : "evaluation-geometry-value-unavailable" };
        }
        if (entry?.construction.kind !== "reference") return target;
        if (entry.construction.target.kind === "forGroupOccurrence") {
          const selected = entry.construction.target;
          const exact=selected.index===null?activeForGroupElementIdMap.get(selected.templateElementId):undefined;
          if(exact)return {kind:"drawable",elementId:exact,geometryType:selected.geometryType,...(selected.pointKey?{pointKey:selected.pointKey}:{}),...(selected.stagePath?{stagePath:selected.stagePath}:{})};
          const row = generatedOccurrenceRowFor(geometryRuntime, selected.templateElementId, selected.index, sourceOrder,
            expression => evaluateTypedExpression(expression, { lookupBinding }));
          if (row) actualReads?.stage(row.generatedElementId, selected.stagePath);
          return row ? { kind: "drawable", elementId: row.generatedElementId, geometryType: selected.geometryType,
            ...(selected.pointKey ? { pointKey: selected.pointKey } : {}),
            ...(selected.stagePath ? { stagePath: selected.stagePath } : {}) } : undefined;
        }
        if (entry.construction.target.kind !== "geometryInputTarget") return target;
        if (seen.has(key)) return undefined;
        const indexed = entry.construction.target.target;
        const environment = { lookupBinding };
        const index = evaluateTypedExpression(indexed.index, environment);
        if (index.status !== "ok" || index.value.kind !== "number" || !Number.isInteger(index.value.value) || index.value.value < 0) return undefined;
        const source = indexed.value ?? nodes.get(indexed.collectionValueId);
        const selected = source ? resolveGeometryCollectionMemberForNode(source, index.value.value, () => environment, {
          resolveSourceCollectionNode: id => nodes.get(id)
        }) : indexed.members[index.value.value];
        if (!selected || selected.kind === "collectionIndex" || selected.kind === "collectionValue") return undefined;
        // Capture the compiler-resolved member identity before installing next.
        // Keep geometry lazy: do not evaluate an unrequested member or branch.
        const captured=captureGeometryCollectionTarget(selected,nodes,lookupBinding,new Set([...seen,key]));
        const projected=captured&&selectedCollectionPointTarget(captured,indexed);
        return projected&&projected.kind!=="collectionIndex"&&projected.kind!=="collectionValue"?projected:undefined;
      };
      const captureGeometryCollectionNode = (
        node: import("../types/geometry").GeometryInputCollectionNode,
        nodes: ReadonlyMap<string, import("../types/geometry").GeometryInputCollectionNode>,
        runtimeGeneration: number | undefined,
        lookupBinding: (bindingId: BindingId) => ScalarEvaluation,
        seen: ReadonlySet<string>,
        lexicalBindings:ReadonlyMap<BindingId,ScalarEvaluation>=new Map()
      ): import("../types/geometry").GeometryInputCollectionNode | undefined => {
        if (node.kind === "capturedMatch") return node;
        if (node.kind === "leaf") {
          // A collection remains present even when one member cannot be
          // captured. Retain that slot's failure until a consumer selects it.
          const targets = node.targets.map(target => captureGeometryCollectionTarget(target, nodes, lookupBinding) ??
            { kind: "capturedUnavailable" as const, geometryType: target.kind === "coordinate" ? "point" as const : target.geometryType,
              issueCode: "evaluation-geometry-value-unavailable" });
          return { ...node, targets };
        }
        if (node.kind === "carryReference") {
          if (seen.has(node.collectionValueId)) return undefined;
          const sourceNode = nodes.get(node.collectionValueId);
          return sourceNode
            ? captureGeometryCollectionNode(
                sourceNode,
                nodes,
                runtimeGeneration,
                lookupBinding,
                new Set([...seen, node.collectionValueId]), lexicalBindings
              )
            : undefined;
        }
        if (node.kind === "geometryValueMap") {
          if (node.source.kind === "node") return node;
          if (node.source.kind === "scalar") {
            const source = node.source;
            // A forwarded snapshot keeps its original occurrence generation.
            if (source.capturedMembers) return node;
            const length = scalarBindingResolver?.resolveCollectionLength?.(source.valueId, node.executionPosition,lexicalBindings);
            if (length === undefined || !Number.isInteger(length) || length < 0 || length > 1000) return undefined;
            const members: number[] = [];
            for (let index = 0; index < length; index++) {
              const result = scalarBindingResolver?.resolveCollectionIndex?.(
                source.valueId, index, { kind: "number" }, length, node.executionPosition, node.executionPosition,lexicalBindings
              );
              if (result?.status !== "ok" || result.value.kind !== "number" || !Number.isFinite(result.value.value)) return undefined;
              members.push(result.value.value);
            }
            return { ...node, source: { ...source, capturedMembers: members },
              ...(runtimeGeneration === undefined ? {} : { runtimeGeneration }) };
          }
          if (seen.has(node.source.valueId)) return undefined;
          const sourceNode = nodes.get(node.source.valueId);
          if (!sourceNode) return undefined;
          const capturedSource = captureGeometryCollectionNode(
            sourceNode,
            nodes,
            runtimeGeneration,
            lookupBinding,
            new Set([...seen, node.source.valueId]),lexicalBindings
          );
          return capturedSource
            ? {
                ...node,
                source: { kind: "node", node: capturedSource },
                ...(runtimeGeneration === undefined ? {} : { runtimeGeneration })
              }
            : undefined;
        }
        if (node.kind === "if") {
          // Freeze the selected identity against the incoming snapshot; an
          // unselected indexed alias must never invalidate this capture.
          const condition = evaluateTypedExpression(node.condition, { lookupBinding });
          if (condition.status !== "ok" || condition.value.kind !== "boolean") return undefined;
          return captureGeometryCollectionNode(condition.value.value ? node.thenBranch : node.elseBranch, nodes, runtimeGeneration, lookupBinding, seen,lexicalBindings);
        }
        if (node.kind === "match") {
          const selected = geometryCollectionMatchSelection(node,evaluateTypedExpression(node.scrutinee,{lookupBinding}));
          if (!selected) return undefined;
          const captured=captureGeometryCollectionNode(selected.arm.value,nodes,runtimeGeneration,
            withGeometryCollectionMatchBindings(lookupBinding,selected.bindings),seen,new Map([...lexicalBindings,...selected.bindings]));
          return captured&&selected.bindings.size?{kind:"capturedMatch",bindings:[...selected.bindings],branch:captured}:captured;
        }
        if (node.kind === "coalesce") {
          const leftBranch = captureGeometryCollectionNode(node.leftBranch, nodes, runtimeGeneration, lookupBinding, seen,lexicalBindings);
          // A captured present (including empty) array owns the result.
          // The unselected fallback must not capture or evaluate its operands.
          if (!leftBranch || leftBranch.kind !== "none") return leftBranch;
          return captureGeometryCollectionNode(node.rightBranch, nodes, runtimeGeneration, lookupBinding, seen,lexicalBindings);
        }
        return node;
      };
      const geometryCollectionSource = (
        source: import("@nuinuicad/nui-language").ImmutableGeometryCollectionSource,
        nodes: ReadonlyMap<string, import("../types/geometry").GeometryInputCollectionNode>,
        runtimeGeneration?: number,
        lookupBinding: (bindingId: BindingId) => ScalarEvaluation = scalarBindingLookupFor(ancestorIterationVariables)
      ) => {
        if (source.kind === "node") return captureGeometryCollectionNode(source.node, nodes, runtimeGeneration, lookupBinding, new Set());
        actualReads?.read(`binding:${source.valueId}`);
        const sourceNode = nodes.get(source.valueId);
        if (!sourceNode) return undefined;
        return captureGeometryCollectionNode(sourceNode, nodes, runtimeGeneration, lookupBinding, new Set([source.valueId]));
      };
      const initializeGeometryCollectionCarries = () => {
        const seeds = actualReads && new Map<string, string>();
        const snapshot = new Map(geometryCollectionNodesByValueId);
        for (const carry of immutableForGroupPlan?.geometryCollectionCarries ?? []) {
          if(moduleDemand&&!moduleDemand.allowsCarrySeed(carryRuntimeOwner,carry.bindingId)){geometryCollectionNodesByValueId.delete(carry.collectionValueId);continue;}
          const evaluate = () => geometryCollectionSource(carry.initializer, snapshot);
          const node = actualReads ? actualReads.carry(carry.collectionValueId, seeds!, evaluate) : evaluate();
          if (node) geometryCollectionNodesByValueId.set(carry.collectionValueId, node);
          else geometryCollectionNodesByValueId.delete(carry.collectionValueId);
        }
        actualReads?.commitCarries(seeds!);
      };
      const commitGeometryCollectionCarries = (ordinal=0, lookupBinding: (bindingId: BindingId) => ScalarEvaluation = scalarBindingLookupFor(ancestorIterationVariables)) => {
        const carries = (immutableForGroupPlan?.geometryCollectionCarries ?? []).filter(carry=>!moduleDemand||moduleDemand.allowsCarryNext(carryRuntimeOwner,ordinal,carry.bindingId));
        if (carries.length === 0) return;
        const ownerId = immutableForGroupPlan!.ownerStatementId;
        const generation = geometryCollectionGenerationByOwner.get(ownerId) ?? 0;
        geometryCollectionGenerationByOwner.set(ownerId, generation + 1);
        const snapshot = new Map(geometryCollectionNodesByValueId);
        const commits = actualReads && new Map<string, string>();
        const nextNodes = new Map<string, import("../types/geometry").GeometryInputCollectionNode>();
        for (const carry of carries) {
          const evaluate = () => geometryCollectionSource(carry.next, snapshot, generation, lookupBinding);
          const node = actualReads ? actualReads.carry(carry.collectionValueId, commits!, evaluate) : evaluate();
          if (node) nextNodes.set(carry.collectionValueId, node);
          else errors.push({
            elementId: element.id,
            elementName: element.name,
            missingDependencyId: carry.bindingId,
            missingDependencyName: carry.bindingId,
            message: `${element.name} の carry next collection を評価できません。`
          });
        }
        actualReads?.commitCarries(commits!);
        for (const [valueId, node] of nextNodes) geometryCollectionNodesByValueId.set(valueId, node);
      };
      const commitGeometryCarries = (incomingBindings: ReadonlyMap<BindingId, ScalarEvaluation> = new Map(),ordinal=0) => {
        if (!immutableForGroupPlan?.geometryCarries?.length) return;
        const commits = actualReads && new Map<string, string>();
        const snapshot = new Map(geometryCarryValues);
        const nextValues = new Map<BindingId, GeometryBuiltinTargetLookupResult>();
        for (const carry of immutableForGroupPlan.geometryCarries) {
          if(moduleDemand&&!moduleDemand.allowsCarryNext(carryRuntimeOwner,ordinal,carry.bindingId))continue;
          const evaluate = () => {
            const incomingLookup = (bindingId: BindingId) => {
              actualReads?.read(`binding:${bindingId}`);
              return incomingBindings.get(bindingId) ?? lookupBinding(bindingId);
            };
            const selectedTarget = selectGeometryCarryTarget(carry.nextTarget, carry.nextSourceOrder, incomingBindings);
            let resolvedTarget: import("@nuinuicad/nui-language").ScalarExpressionResolvedGeometryTarget | undefined;
            if (selectedTarget?.kind === "geometryValueConstruction") {
              const occurrenceKey = geometryValueOccurrenceKey(selectedTarget.occurrence);
              actualReads?.carryGeometry(`geometry-value:${occurrenceKey}`);
              computedGeometryValues.delete(occurrenceKey);
              for (let index = geometryValueErrors.length - 1; index >= 0; index -= 1) {
                if (geometryValueOccurrenceKey(geometryValueErrors[index]!.occurrence) === occurrenceKey) geometryValueErrors.splice(index, 1);
              }
              const previousBindingLookup = activeGeometryValueBindingLookup;
              activeGeometryValueBindingLookup = incomingLookup;
              try {
                evaluateValue({
                  sourceStatementId: selectedTarget.sourceStatementId,
                  sourceStatementIndex: selectedTarget.sourceStatementIndex,
                  declaredInterfaceType: selectedTarget.geometryType,
                  occurrence: selectedTarget.occurrence,
                  sourceExecutionPosition: carry.nextSourceOrder,
                  executionPosition: carry.nextSourceOrder,
                  construction: selectedTarget.construction
                }, undefined, true);
              } finally {
                activeGeometryValueBindingLookup = previousBindingLookup;
              }
              resolvedTarget = {
                kind: "geometryValue",
                occurrence: selectedTarget.occurrence,
                statementId: selectedTarget.sourceStatementId,
                statementIndex: carry.nextSourceOrder,
                geometryType: selectedTarget.geometryType
              };
            } else if (selectedTarget) {
              resolvedTarget = selectedTarget;
            }
            if (resolvedTarget?.kind === "geometryValue") {
              const key = geometryValueOccurrenceKey(resolvedTarget.occurrence);
              const entry = lazyFrameGeometryValues.get(key);
              if (entry) {
                computedGeometryValues.delete(key);
                const previousLookup = activeGeometryValueBindingLookup;
                activeGeometryValueBindingLookup = incomingLookup;
                try { evaluateGeometryValueEntry(entry, carry.nextSourceOrder, true); }
                finally { activeGeometryValueBindingLookup = previousLookup; }
              }
            }
            const next = resolvedTarget
              ? resolveCarryNext(resolvedTarget, carry.nextSourceOrder, lookupBinding, snapshot)
              : undefined;
            if (next && next.kind !== "unavailable") nextValues.set(carry.bindingId, next);
            else if (hasGeometryMembers() &&
              resolvedTarget?.kind === "geometryValueForBinder" &&
              resolvedTarget.binderId === iterationBindingId) {
              // A failed collection member consumes this iteration's geometry
              // carry as unavailable, matching the active binder semantics.
              geometryCarryValues.delete(carry.bindingId);
            }
            else {
              geometryCarryValues.delete(carry.bindingId);
              errors.push({
                elementId: element.id,
                elementName: elementDisplayName(element),
                missingDependencyId: carry.bindingId,
                missingDependencyName: carry.bindingId,
                message: `${elementDisplayName(element)} の carry next geometry を評価できません。`
              });
            }
          };
          if (actualReads) actualReads.carry(carry.bindingId, commits!, evaluate);
          else evaluate();
        }
        actualReads?.commitCarries(commits!);
        for (const [bindingId, value] of nextValues) geometryCarryValues.set(bindingId, value);
      };

      initializeGeometryCarries();
      initializeGeometryCollectionCarries();
      const batchMember = batchByLoop?.get(sourceForGroup.id);
      const requestedLoop = batchMember ?? localLoopRequest;
      const requestedReachIndex = batchMember ? {} : reachIndex;
      const requestedAncestors = batchMember?.ancestor ? localLoopAncestorIds(batchMember) : localLoopAncestors;
      const localSelection = requestedLoop?.selected;
      // This carrier admits only the exact loop declaration from the compiled
      // graph; a same-name value and final document history are not witnesses.
      const localConst = localSelection?.kind === "const-name" || localSelection?.kind === "const-expression"
        ? localSelection : undefined;
      const moduleInstanceId = requestedLoop?.moduleInstanceId;
      const generatedModuleOuter = moduleInstanceId && requestedAncestors?.length === 1 &&
        !requestedLoop.collection ? requestedAncestors[0] : undefined;
      const outerStep = generatedModuleOuter ? ancestorOccurrencePath[0] : undefined;
      const outerVariable = generatedModuleOuter ? ancestorIterationVariables[0] : undefined;
      const remappedModuleFrame = generatedModuleOuter && outerStep?.templateForGroupId === generatedModuleOuter &&
        ancestorOccurrencePath.length === 1 && ancestorIterationVariables.length === 1 &&
        outerVariable?.bindingId === `binding:iteration:${generatedModuleOuter}` &&
        outerVariable.id === `${generatedModuleOuter}:iteration` && !outerVariable.scalarValueOverride &&
        Number.isSafeInteger(outerStep.iterationIndex) && outerStep.iterationIndex >= 0 &&
        element.id === forGroupGeneratedElementId({ forGroupId: generatedModuleOuter,
          templateElementId: sourceForGroup.id, iterationIndex: outerStep.iterationIndex }) &&
        element.parentGroupId === forGroupGeneratedElementId({ forGroupId: generatedModuleOuter,
          templateElementId: moduleInstanceId!, iterationIndex: outerStep.iterationIndex });
      const moduleInspectionOwner = moduleInstanceId && requestedLoop.ownerElementId === sourceForGroup.id &&
        sourceForGroup.parentGroupId === moduleInstanceId &&
        (generatedModuleOuter ? remappedModuleFrame : !requestedAncestors && element.id === sourceForGroup.id &&
          !ancestorOccurrencePath.length && !ancestorIterationVariables.length) &&
        (batchMember ? trustedModuleBatchParents?.has(moduleInstanceId)
          : instanceSnapshots.length === 1 && instanceSnapshots[0]?.instanceId === moduleInstanceId &&
            instanceSnapshots[0]?.instancePath?.length === 1) &&
        moduleMutationOwner && mutationOwner === moduleMutationOwner &&
        moduleMutationOwner.ownerStatementId === requestedLoop.ownerStatementId &&
        moduleMutationOwner.scopeId === requestedLoop.scopeId &&
        moduleMutationOwner.iterationBindingId === requestedLoop.iterationBindingId
        ? moduleMutationOwner : undefined;
      const selectedVersion = localConst ? options.bindingVersions?.versionsById.get(localConst.statementId) : undefined;
      const selectedChain = selectedVersion?.control.ownerChain;
      const lexical = localConst?.lexical;
      const conditional = lexical?.kind === "if" ? lexical : lexical?.conditional;
      const branchOwner = conditional ? selectedChain?.at(-1) : undefined;
      const selectedOwner = selectedChain?.at(conditional ? -2 : -1);
      const provenConst = localConst && selectedVersion?.kind === "declare" &&
        selectedVersion.bindingId === localConst.bindingId && selectedVersion.sourceOrder === localConst.sourceOrder &&
        selectedVersion.scopeId === (lexical?.scopeId ?? moduleInspectionOwner?.scopeId ?? `for:${sourceForGroup.id}`) &&
        selectedChain?.length === (requestedAncestors?.length ?? 0) + 1 + (conditional ? 1 : 0) &&
        (!conditional || branchOwner?.kind === "conditionalBranch" && branchOwner.ownerStatementId === conditional.ownerId &&
          branchOwner.scopeId === `if:${conditional.ownerId}:${conditional.branch}` && branchOwner.branch === conditional.branch) &&
        !requestedAncestors?.some((id, index) => {
          const parent = selectedChain[index];
          return parent?.kind !== "forGroup" || parent.ownerStatementId !== id || parent.scopeId !== `for:${id}`;
        }) &&
        selectedOwner?.kind === "forGroup" && selectedOwner.ownerStatementId === (moduleInspectionOwner?.ownerStatementId ?? sourceForGroup.id) &&
        (!moduleInspectionOwner || selectedOwner.scopeId === moduleInspectionOwner.scopeId && selectedOwner.iterationBindingId === iterationBindingId) &&
        selectedVersion.initialState.kind !== "poisoned" &&
        (localConst.kind === "const-expression" || selectedVersion.declaredType.kind === localConst.valueType) &&
        selectedVersion.initializer?.span.start === localConst.rootSpan.start &&
        selectedVersion.initializer.span.end === localConst.rootSpan.end &&
        (localConst.kind === "const-expression" ||
          (localConst.targetPath.length === 0 && localConst.targetSpan.start === localConst.rootSpan.start &&
            localConst.targetSpan.end === localConst.rootSpan.end));
      const carryPhase=requestedLoop?.carryPhase;
      const selectedCarry=carryPhase&&immutableForGroupPlan?.carries.length===1?immutableForGroupPlan.carries[0]:undefined;
      const carryExecution=immutableForGroupPlan?.executionOwner;
      const phaseRoot=carryPhase?.kind==="seed"?selectedCarry?.initializer:carryPhase?.kind==="next"?selectedCarry?.nextExpression:selectedVersion?.initializer;
      const seedInvocation=carryPhase?.kind==="seed"&&iterationValues.length!==1;
      const seedCollection=seedInvocation&&requestedLoop?.collection?.valueType==="number"
        ? options.scalarProgram?.collectionValues?.find(value=>value.valueId===requestedLoop.collection?.valueId)
        : undefined;
      const seedSource=seedCollection?.kind==="literal"&&
        seedCollection.members.length===iterationValues.length&&
        seedCollection.members.every(member=>(member.kind==="literal"||member.kind==="binding")&&member.type.kind==="number")&&
        iterationValueOverrides?.length===iterationValues.length&&
        iterationValueOverrides.every(value=>value.status==="ok"&&value.type.kind==="number"&&value.value.kind==="number"&&Number.isFinite(value.value.value));
      const provenCarryPhase=carryPhase&&localConst?.kind==="const-expression"&&localConst.valueType==="number"&&
        !localConst.lexical&&!localConst.targetPath.length&&
        !moduleInstanceId&&!requestedAncestors&&!ancestorOccurrencePath.length&&!sourceForGroup.parentGroupId&&
        (requestedLoop?.collection?seedInvocation&&seedSource:!forGroupElement.iterationSource)&&
        (seedInvocation||iterationValues.length===1)&&linearMutationEnabled&&
        immutableForGroupPlan?.ownerStatementId===sourceForGroup.id&&carryExecution?.scopeId===requestedLoop.scopeId&&
        carryExecution.iterationBindingId===iterationBindingId&&carryExecution.entrySourceOrder!==undefined&&
        !immutableForGroupPlan.geometryCarries?.length&&!immutableForGroupPlan.collectionCarries?.length&&!immutableForGroupPlan.geometryCollectionCarries?.length&&
        selectedCarry?.declaredType.kind==="number"&&selectedCarry.bindingId===carryPhase.carryBindingId&&
        selectedCarry.nextBindingId===carryPhase.nextBindingId&&selectedCarry.nextSourceOrder===carryPhase.nextSourceOrder&&
        phaseRoot?.type?.kind==="number"&&phaseRoot.span.start===localConst.rootSpan.start&&phaseRoot.span.end===localConst.rootSpan.end&&
        localConst.targetSpan.start===phaseRoot.span.start&&localConst.targetSpan.end===phaseRoot.span.end&&
        (carryPhase.kind==="seed"?localConst.bindingId===selectedCarry.bindingId&&localConst.statementId===sourceForGroup.id&&localConst.sourceOrder===carryExecution.entrySourceOrder
          :carryPhase.kind==="next"?localConst.bindingId===selectedCarry.nextBindingId&&localConst.statementId===selectedCarry.nextBindingId&&localConst.sourceOrder===selectedCarry.nextSourceOrder
          :provenConst&&localConst.sourceOrder>carryExecution.entrySourceOrder&&localConst.sourceOrder<carryExecution.exitSourceOrder);
      const ancestorDepth = requestedAncestors?.indexOf(sourceForGroup.id) ?? -1;
      const depth = ancestorDepth >= 0 ? ancestorDepth
        : sourceForGroup.id === requestedLoop?.ownerElementId ? requestedAncestors?.length ?? -1 : -1;
      const selectedCollectionLeaf = Boolean(requestedLoop?.collection && sourceForGroup.id === requestedLoop.ownerElementId);
      const nestedPath = requestedAncestors && depth >= 0 && ancestorOccurrencePath.length === depth &&
        ancestorIterationVariables.length === depth &&
        (selectedCollectionLeaf || iterationValueOverrides === undefined && forGroupElement.iterationSource === undefined) &&
        (depth === 0 ? sourceForGroup.parentGroupId == null && element.id === sourceForGroup.id
          : depth === 1 && generatedModuleOuter && sourceForGroup.id === requestedLoop?.ownerElementId
            ? Boolean(moduleInspectionOwner)
            : sourceForGroup.parentGroupId === requestedAncestors[depth - 1] && element.id !== sourceForGroup.id) &&
        ancestorOccurrencePath.every((step, i) => step.templateForGroupId === requestedAncestors[i] &&
          ancestorIterationVariables[i]?.bindingId === `binding:iteration:${step.templateForGroupId}` &&
          !ancestorIterationVariables[i]?.scalarValueOverride)
        ? ancestorOccurrencePath.map((step, i) => ({ ordinal: step.iterationIndex, binder: ancestorIterationVariables[i]!.value }))
        : undefined;
      if (nestedPath && depth === 0 && requestedLoop && ++nestedParentInvocations === 1) {
        if (batchMember) {
          if (batchMember.ancestor?.ownerId !== siblingBatchOuter) {
            activeBatchNested = batchCapture?.beginNested(batchMember);
            nestedLoop = activeBatchNested?.nested;
          }
        } else nestedLoop = createNestedNumericLoopInspection(requestedLoop);
      }
      const requestedMemberType = requestedLoop?.collection?.valueType;
      const geometryWitness = typeof requestedMemberType === "object" && requestedMemberType.kind === "geometryMember"
        ? requestedMemberType : undefined;
      const actualGeometryCollection = geometryWitness && provenConst && localConst?.valueType === "number" &&
        !lexical && !moduleInstanceId && !requestedAncestors && !conditionRequest &&
        forGroupElement.iterationElementValueType?.kind === geometryWitness.geometryKind &&
        forGroupElement.iterationSourceValueId !== undefined &&
        options.geometryCollectionNodesByValueId?.get(forGroupElement.iterationSourceValueId)?.kind === "leaf" &&
        (iterationGeometryMembersForLoop !== undefined || iterationValues.length === 0) &&
        geometryInspectionRootMatches(selectedVersion?.initializer ?? undefined, iterationBindingId, geometryWitness.geometryKind);
      const recordFieldWitness = typeof requestedMemberType === "object" && requestedMemberType.kind === "recordField"
        ? requestedMemberType : undefined;
      const recordProjection = recordFieldWitness ? forGroupElement.iterationRecordProjection : undefined;
      const projectedField = recordProjection?.fields[0];
      const actualRecordField = recordFieldWitness && linearMutationEnabled && provenConst && !conditionRequest &&
        forGroupElement.iterationElementValueType?.kind === "record" &&
        forGroupElement.iterationElementValueType.identity === recordFieldWitness.recordStatementId &&
        recordProjection?.typeIdentity === recordFieldWitness.recordStatementId && recordProjection.fields.length === 1 &&
        projectedField?.bindingId === recordFieldWitness.bindingId &&
        projectedField.recordStatementId === recordFieldWitness.recordStatementId &&
        projectedField.fieldIndex === recordFieldWitness.fieldIndex && projectedField.type.kind === "number" &&
        projectedField.fieldPath?.length === 1 &&
        projectedField.fieldPath[0]?.recordStatementId === recordFieldWitness.recordStatementId &&
        projectedField.fieldPath[0]?.fieldIndex === recordFieldWitness.fieldIndex &&
        (iterationRecordFieldOverrides !== undefined || iterationValues.length === 0) &&
        orderedRecordInspectionRootMatches(selectedVersion?.initializer ?? undefined, recordFieldWitness.bindingId);
      const observeLocalRange = requestedLoop && (carryPhase ? provenCarryPhase :
        (localSelection?.kind === "binder" || !!conditionRequest || provenConst)&&
        !(immutableForGroupPlan?.carries.length&&!moduleInstanceId&&!requestedAncestors)) &&
        requestedLoop.ownerElementId === sourceForGroup.id &&
        requestedLoop.ownerStatementId === (moduleInspectionOwner?.ownerStatementId ?? sourceForGroup.id) &&
        (moduleInstanceId ? !!moduleInspectionOwner &&
          (!!provenConst || batchMember && localSelection?.kind === "binder" &&
            localSelection.sourceOrder === options.moduleMaterialization?.scalarExecutionPositionByRuntimeElementId?.get(sourceForGroup.id)) &&
          (!generatedModuleOuter || Boolean(nestedPath))
          : requestedAncestors ? nestedPath && depth === requestedAncestors.length
            : sourceForGroup.id === element.id && sourceForGroup.parentGroupId == null) &&
        requestedLoop.scopeId === (moduleInspectionOwner?.scopeId ?? `for:${sourceForGroup.id}`) && requestedLoop.iterationBindingId === iterationBindingId &&
        requestedLoop.requiresExecutionOrdering === linearMutationEnabled &&
        (requestedLoop.collection
          ? forGroupElement.iterationSource !== undefined &&
            forGroupElement.iterationSourceValueId === requestedLoop.collection.valueId &&
            (geometryWitness ? actualGeometryCollection : recordFieldWitness ? actualRecordField : iterationValueOverrides !== undefined &&
              localLoopMemberTypeMatches(requestedLoop.collection.valueType, forGroupElement.iterationElementType))
          : iterationValueOverrides === undefined && forGroupElement.iterationSource === undefined);
      const selectedMemberType = observeLocalRange ? requestedLoop?.collection?.valueType : undefined;
      const choiceMember = typeof selectedMemberType === "object" && selectedMemberType.kind === "choice"
        ? { bindingId: iterationBindingId, type: selectedMemberType } : undefined;
      const geometrySelection = geometryWitness && actualGeometryCollection
        ? { bindingId: iterationBindingId, geometryKind: geometryWitness.geometryKind } : undefined;
      const beginLocalLoopCapture = (route: "generic" | "ordered") => {
        if (nestedPath && siblingBatchOuter && batchMember?.ancestor?.ownerId === siblingBatchOuter) {
          if (depth === 0) {
            activeSiblingBatch = batchCapture?.beginSiblings(siblingBatchOuter, route, iterationValues.length);
            return activeSiblingBatch?.parent;
          }
          return observeLocalRange ? activeSiblingBatch?.child(batchMember, nestedPath, route, iterationValues.length) : undefined;
        }
        if (nestedPath && (ancestorDepth >= 0 || observeLocalRange)) {
          const capture = nestedLoop?.begin(nestedPath, route, iterationValues.length);
          if (observeLocalRange && conditionRequest && capture) {
            conditionFrame = { runtimeOwner: element.id, depth: nestedPath.length + 1, budget: capture.budgetForNext };
          }
          return capture;
        }
        if (!observeLocalRange) return undefined;
        if (batchMember) return route === "ordered" ? batchCapture?.begin(batchMember, iterationValues.length) : undefined;
        localLoopInspectionResult = undefined;
        if (++localLoopInvocations !== 1) return undefined;
        const capture = createLocalLoopInspectionCapture(requestedLoop, { route, iterationCount: iterationValues.length });
        if (conditionRequest && capture) {
          conditionFrame = { runtimeOwner: element.id, depth: 1, budget: capture.budgetForNext };
        }
        return capture;
      };
      const isCurrentGeometryWitness = (index: number): boolean => {
        if (!geometryWitness) return false;
        const member = iterationGeometryMembersForLoop?.[index];
        return member !== undefined && activeGeometryMembersByBinderId.get(iterationBindingId) === member &&
          (member.kind === "coordinate" ? geometryWitness.geometryKind === "point" :
            member.kind === "drawable" && member.geometryType === geometryWitness.geometryKind &&
              member.pointKey === undefined && member.stagePath === undefined);
      };
      type Member = NonNullable<LocalLoopInspectionResult["rows"][number]["member"]>;
      const memberFor = (prepared: ScalarEvaluation | undefined): Member | "failed" | undefined => {
        const type = selectedCollectionLeaf ? requestedLoop?.collection?.valueType : undefined;
        if (!type || geometryWitness) return undefined;
        if (!prepared || prepared.status !== "ok" || !localLoopMemberTypeMatches(type, prepared.type) ||
            !localLoopMemberMatches(type, prepared.value)) return "failed";
        return prepared.value;
      };
      const retireCondition = (capture: NonNullable<ReturnType<typeof beginLocalLoopCapture>>,
        ordinal: number, binder: number, witness: Parameters<typeof capture.retire>[2], member?: Member) => {
        const receipt = conditionReceipt;
        conditionReceipt = undefined;
        if (!receipt) capture.retire(ordinal, binder, witness, { kind: "unreached" });
        else if (receipt.ordinal !== ordinal || !receipt.result) capture.finish("aborted");
        else if (receipt.result === "budget") capture.retire(ordinal, binder, witness, { kind: "budget" });
        else if (receipt.result.kind === "success") capture.retire(ordinal, binder, witness,
          { kind: "success", value: receipt.result.value, nodes: receipt.nodes, probed: true }, member);
        else capture.retire(ordinal, binder, witness, { kind: receipt.result.kind, nodes: receipt.nodes });
      };
      const retireConstName = (capture: NonNullable<ReturnType<typeof beginLocalLoopCapture>>,
        ordinal: number, binder: number, witness: Parameters<typeof capture.retire>[2],
        observed: ScalarEvaluation | undefined, member?: Member) => {
        if (!observed) capture.retire(ordinal, binder, witness, { kind: "unreached" });
        else if (observed.status !== "ok") capture.retire(ordinal, binder, witness, { kind: "failed" });
        else if (localSelection?.kind !== "const-name" || observed.type.kind !== localSelection.valueType ||
            (observed.value.kind !== "number" && observed.value.kind !== "boolean" && observed.value.kind !== "string")) {
          capture.finish("aborted");
        } else capture.retire(ordinal, binder, witness, { kind: "success", value: observed.value, nodes: 1 }, member);
      };
      const retireConstExpression = (capture: NonNullable<ReturnType<typeof beginLocalLoopCapture>>,
        ordinal: number, binder: number, witness: Parameters<typeof capture.retire>[2],
        observed: ScalarEvaluation | undefined, probe: ReturnType<typeof createLocalLoopExpressionProbe> | undefined,
        member?: Member) => {
        if (probe) {
          const result = probe.finish(observed);
          if (result) capture.retire(ordinal, binder, witness, result, member);
          else capture.finish("aborted");
        } else if (!observed) capture.retire(ordinal, binder, witness, { kind: "unreached" });
        else capture.retire(ordinal, binder, witness, observed.status === "ok" ? { kind: "budget" } : { kind: "failed" });
      };
      // Bind generated inspection only for the admitted owner. Otherwise the
      // scheduler and iteration body call the original evaluator directly.
      const observeGeneratedDrawable = admittedGenerated?.ownerElementId === element.id
        ? (capture: NonNullable<ReturnType<typeof beginLocalLoopCapture>>):
          typeof evaluateRuntimeElement => (drawable, template, bindings, ids, path) => {
          const step = path?.length === 1 ? path[0] : undefined;
          const binder = bindings?.at(-1);
          const selected = admittedGenerated && !generatedReceiptTruncated && template?.id === admittedGenerated.source.elementId &&
            step?.templateForGroupId === sourceForGroup.id && binder?.bindingId === iterationBindingId &&
            !generatedFrame && capture.budgetForNext() &&
            drawable.id === forGroupGeneratedElementId({
              forGroupId: element.id, templateElementId: template.id, iterationIndex: step.iterationIndex
            });
          if (!selected) return evaluateRuntimeElement(drawable, template, bindings, ids, path);
          const target = admittedGenerated!.source;
          const frame = { elementId: drawable.id, ordinal: step.iterationIndex, binder: binder.value };
          generatedFrame = frame;
          let splice: MaterializedLegacyArithmeticOperator | undefined;
          const ordinaryMaterialize = materializeRuntimeNumeric;
          const ordinaryEvaluate = evaluateRuntimeDrawable;
          materializeRuntimeNumeric = (...args) => {
            const [runtime, entries, , , , , , , source] = args;
            if (runtime.id !== frame.elementId || source?.id !== target.elementId ||
                !entries?.some(entry => entry.parameterKey === target.key && entry.references.length && !entry.typedExpression) ||
                !spendGeneratedInspectionWork?.(target.expression)) return ordinaryMaterialize(...args);
            const result = materializeSelectedLegacyNumericBindingElement(
              { target, sourceRevision: target.sourceRevision, runtimeElementId: frame.elementId }, ...args
            );
            if (result.ok) splice = result.legacyArithmeticOperator;
            return result;
          };
          evaluateRuntimeDrawable = (runtime, context, registries) => {
            if (runtime.id !== frame.elementId || runtime.type !== "freePoint" || !splice ||
                splice.runtimeElementId !== runtime.id || splice.key !== target.key) {
              return ordinaryEvaluate(runtime, context, registries);
            }
            const operand = runtime[target.key];
            if (typeof operand !== "object" || operand.resolvedReferences?.length ||
                operand.expression !== splice.expression || !spendGeneratedInspectionWork?.(splice.expression)) {
              return ordinaryEvaluate(runtime, context, registries);
            }
            const observed = splice;
            return ordinaryEvaluate(runtime, { ...context, observeLegacyPointCoordinate: {
              key: target.key,
              operator: observed.operatorSpan,
              ...(observed.rawValue !== undefined ? { consumedOperand: true as const } : {}),
              applied: (reduction, coordinate) => {
                const geometry = computedGeometry.get(runtime.id);
                if (observed.rawValue !== undefined && !Object.is(reduction.value, observed.rawValue)) return;
                const span = observed.projectConsumedToNormalized(reduction.span);
                if (!pendingGenerated && span && geometry?.kind === "point" &&
                    Object.is(geometry[target.key], coordinate)) pendingGenerated = {
                  generatedElementId: frame.elementId, ordinal: frame.ordinal,
                  binder: frame.binder, coordinate, value: reduction.value, span, geometry
                };
              }
            } }, registries);
          };
          try {
            evaluateRuntimeElement(drawable, template, bindings, ids, path);
          } finally {
            evaluateRuntimeDrawable = ordinaryEvaluate;
            materializeRuntimeNumeric = ordinaryMaterialize;
            generatedFrame = undefined;
          }
        } : undefined;
      if (linearMutationResolver && mutationOwner) {
        if (!options.statementInfoByElementId) {
          throw new Error("evaluateElements: forGroup mutation requires compiled generated statement mapping");
        }
        const templates = forGroupOwnedTemplateElements(elements, (sourceElement ?? element).id);
        const ownedTemplateIds = new Set(templates.map((templateElement) => templateElement.id));
        const statements: ForGroupExecutionStatement[] = templates.map((templateElement) => {
          const statement = options.statementInfoByElementId!.get(templateElement.id);
          const sourceOrder = options.scalarExecutionPositionByElementId?.get(templateElement.id) ?? statement?.statementIndex;
          if (sourceOrder === undefined) throw new Error(`evaluateElements: no compiled execution mapping for forGroup template ${templateElement.id}`);
          return { kind: "element" as const, sourceOrder, templateElementId: templateElement.id };
        });
        statements.push({
          kind: "exit",
          sourceOrder: immutableForGroupPlan?.executionOwner?.exitSourceOrder ?? mutationOwner.exitSourceOrder
        });
        let frame:import("./moduleDemandExecution").OrdinaryFrameDemand|undefined;
        const frameSelections = new Map<ElementId,"then"|"else"|null>();
        let frameDirty = true;
        let frameOrdinal=-1;
        let expandedIteration = -1;
        let generatedByTemplateId = new Map<ElementId, CadElement>();
        let rowByTemplateId = new Map<ElementId, ForGroupGeneratedRow>();
        let childAncestorIterationVariables: ForGroupIterationBinding[] = ancestorIterationVariables;
        let childAncestorElementIdMap: Map<ElementId, ElementId> = new Map(ancestorElementIdMap);
        let childAncestorOccurrencePath: readonly ForGroupGeneratedOccurrenceStep[] = ancestorOccurrencePath;
        const frameInputs = frameInputIdsByOwner.get(mutationOwner.ownerStatementId);
        const localLoopCapture = beginLocalLoopCapture("ordered");
        const collectOrderedGenerated = admittedGenerated?.executionMode === "ordered" &&
          admittedGenerated.ownerElementId === element.id && mutationOwner.ownerStatementId === admittedGenerated.ownerStatementId &&
          mutationOwner.scopeId === admittedGenerated.scopeId && iterationBindingId === admittedGenerated.iterationBindingId &&
          !immutableForGroupPlan?.carries.length && !immutableForGroupPlan?.geometryCarries?.length &&
          !immutableForGroupPlan?.geometryCollectionCarries?.length;
        let generatedErrorsBeforeIteration: number | undefined;
        const evaluateGeneratedDrawable = collectOrderedGenerated && localLoopCapture && observeGeneratedDrawable
          ? observeGeneratedDrawable(localLoopCapture) : evaluateRuntimeElement;
        const startIteration = (iterationIndex: number) => {
            frameSelections.clear();frameDirty = true;frameOrdinal=iterationIndex;
            activeForGroupElementIdMap=new Map([...ancestorElementIdMap,...[...ownedTemplateIds].map(templateElementId=>[templateElementId,forGroupGeneratedElementId({forGroupId:element.id,templateElementId,iterationIndex})] as const)]);
            installIterationBindings(iterationIndex);
            if (hasGeometryMembers()) {
              installGeometryBinder(iterationBindingId, geometryMemberAt(iterationIndex), geometryMemberIsExplicitNone(iterationIndex));
            }
            resetLazyGeometryFrame(mutationOwner.ownerStatementId, false);
        };
        const startGeneratedIteration = collectOrderedGenerated ? (iterationIndex: number) => {
          generatedErrorsBeforeIteration = errors.length;
          pendingGenerated = undefined;
          startIteration(iterationIndex);
        } : startIteration;
        let observedExit = -1;
        let observedDeclaration: { iteration: number; value: ScalarEvaluation } | undefined;
        let observedCarry: ScalarEvaluation | undefined;
        let expressionProbe: ReturnType<typeof createLocalLoopExpressionProbe> | undefined;
        const runOrderedForGroup = () => runOrderedGeometryForGroup!({
          ownerStatementId: mutationOwner.ownerStatementId,
          ...(moduleDemand?{allowsCarrySeed:(id:BindingId)=>moduleDemand.allowsCarrySeed(carryRuntimeOwner,id),allowsCarryNext:(ordinal:number,id:BindingId)=>moduleDemand.allowsCarryNext(carryRuntimeOwner,ordinal,id)}:{}),
          ...(moduleDemand&&(immutableForGroupPlan?.carries.length||immutableForGroupPlan?.geometryCarries?.length||immutableForGroupPlan?.collectionCarries?.length||immutableForGroupPlan?.geometryCollectionCarries?.length) ? {frameReceipt:(ordinal:number,evaluate:(expression:TypedScalarExpression)=>ScalarEvaluation,sourceEndpoint?:string)=>
            moduleDemand.carryFrameReceipt(carryRuntimeOwner,ordinal,evaluate,sourceEndpoint)}:{}),
          onDemandedBinding:(binding, failed)=>{
            const owner=moduleDemand?.bindingOwner(binding);
            const call = owner && childAncestorElementIdMap.get(owner);
            if (!call) return;
            actualReads?.linkLocalToCall(binding, call);
            if (failed) failedGeneratedCalls.add(call);
          },
          ordinaryFrameBindingRequiresDemand:moduleDemand?.frameBindingRequiresDemand,
          retainVersion:(version,liveFrame,resume)=>{
            const path=[...ancestorOccurrencePath,{templateForGroupId:sourceForGroup.id,iterationIndex:liveFrame.iterationIndex}];
            const ids=new Map(activeForGroupElementIdMap);
            const controllers=version.control.ownerChain.filter(owner=>owner.kind==="conditionalBranch").map(owner=>owner.ownerStatementId);
            const frontier=retainedFrontier(`binding:${version.bindingId}`,ids,path,liveFrame,version.sourceOrder,controllers,version.bindingId);
            if(!frontier)return false;
            const context=linearMutationResolver.retainOrderedFrame(liveFrame,frontier.selection);
            const lexicalGeometry=captureRetainedLexicalGeometry(path);
            const key=retainedBindingKey(version.bindingId,path);
            retainedScopedOrdinalEvents.retain(key,{wait:frontier.waits[0]!,waits:frontier.waits,dependencies:frontier.dependencies,run:(_receipt,quiescent)=>{
              if(quiescent){retainedVersionValues.set(key,unavailableScalarBinding());return;}
              const previous=activeForGroupElementIdMap;activeForGroupElementIdMap=ids;
              try{
                retainedInputs(context,frontier);
                const value=withRetainedLexicalGeometry(lexicalGeometry,()=>resume(context));
                if(value)retainedVersionValues.set(key,value);
              }finally{activeForGroupElementIdMap=previous;}
            }});
            return true;
          },

          ordinaryFrameDemand:evaluate=>{
            if(frameDirty){
              frame=moduleDemand?.ordinaryFrame(sourceForGroup.id,ownedTemplateIds,conditionalBranchSelections,evaluate,id=>frameSelections.get(id),{owner:carryRuntimeOwner,ordinal:frameOrdinal});
              frameDirty=false;
            }
            return frame?.endpointIds;
          },
          frameDemands: moduleDemand?.isSparseTemplate(sourceForGroup.id)
            ? moduleDemand.frameDemands(carryRuntimeOwner) ?? moduleDemand.nestedFrameDemands(sourceForGroup.id,
              ancestorOccurrencePath, forGroupGeneratedRows, iterationValues.length)
            : undefined,
          ...((frameInputs || moduleDemand) && options.typedDependencyGraph ? {
            activeBindingPrerequisites: (
              endpointId: string,
              evaluateController: (expression: TypedScalarExpression, locals: ReadonlyMap<BindingId, ScalarEvaluation>) => ScalarEvaluation
            ) => {
              const bindings: BindingId[] = [];
              let pending = false;
              for (const edge of options.typedDependencyGraph!.directByEndpointId.get(endpointId) ?? []) {
                if (edge.to.kind !== "binding") continue;
                let active = true;
                if (edge.requiredness === "conditional") {
                  // Forward declarations alone never justify executing a guard.
                  if (!frameInputs) continue;
                  // Each guard path owns its lexical introductions. Neither
                  // sibling paths nor the next iteration inherit its values.
                  const locals = new Map<BindingId, ScalarEvaluation>();
                  for (const guard of edge.activation?.guards ?? []) {
                    if (guard.staticSelection === "selected") continue;
                    if (guard.staticSelection === "unselected") { active = false; break; }
                    let branch: string | undefined;
                    if (guard.controllerExpression && guard.controllerKind !== "geometry-value-coalesce") {
                      const evaluation = evaluateController(guard.controllerExpression, locals);
                      if (evaluation.status === "ok") {
                        const { type, value } = evaluation;
                        branch = typedDependencyScalarControllerBranch(evaluation,[guard.branch]);
                        if (guard.controllerBinderId && guard.branch === "match:some" &&
                            branch === guard.branch && type.kind === "optional" && value.kind !== "none") {
                          const inner = type.valueType;
                          if (inner.kind === "number" || inner.kind === "boolean" || inner.kind === "string" || inner.kind === "choice") {
                            locals.set(guard.controllerBinderId, { status: "ok", type: inner, value });
                          }
                        }
                      } else pending = true;
                    } else branch = conditionalBranchSelections.get(guard.controllerId);
                    if (branch !== guard.branch) { active = false; break; }
                  }
                }
                if (active) bindings.push(edge.to.id);
              }
              return { bindings, pending };
            }
          } : {}),
          loopScopeId: mutationOwner.scopeId,
          // This is the compiler's established iteration binding identity.
          iterationBindingId: mutationOwner.iterationBindingId ?? `binding:iteration:${mutationOwner.ownerStatementId}`,
          iterationValues,
          ...(iterationValueOverrides ? { iterationValueOverrides } : {}),
          ...(iterationRecordFieldOverrides ? { iterationRecordFieldOverrides } : {}),
          ...(readOptionalRecordFields ? { readIterationRecordFields: readOptionalRecordFields } : {}),
          statements,
          ...(localLoopCapture ? {
            ...(provenCarryPhase&&carryPhase.kind!=="local"?{
              inspectionCarryPhase:{kind:carryPhase.kind,bindingId:carryPhase.carryBindingId,nextBindingId:carryPhase.nextBindingId,
                onCommitted:(value:ScalarEvaluation)=>{
                  if(observedCarry!==undefined){localLoopCapture.finish("aborted");return;}
                  observedCarry=value;
                  if(seedInvocation){
                    if("observeSeedInvocation" in localLoopCapture)localLoopCapture.observeSeedInvocation(value);
                    else localLoopCapture.finish("aborted");
                  }
                }}
            }:{}),
            ...(localLoopCapture && provenConst && selectedVersion ? {
              inspectionDeclaration: {
                versionId: selectedVersion.id,
                ...(localConst?.kind === "const-expression" && !carryPhase ? {
                  captureForFrame: () => {
                    const budget = localLoopCapture.budgetForNext();
                    const root = selectedVersion.initializer;
                    const direct = !localLoopAncestors && !localLoopRequest?.collection && !lexical;
                    const role = localConst.targetPath[0];
                    const literalTarget = direct && role?.role === "geometryArgumentIndex" && role.index === 0 &&
                      localConst.targetPath.length === 1 && root?.kind === "call" && root.name === "distance" &&
                      root.args.length === 2 && root.args[1]?.kind === "geometryReference" &&
                      root.args[1].target?.kind !== "forGroupOccurrence" && root.args[0]?.kind === "geometryReference"
                      ? root.args[0].target : undefined;
                    const selectedPropertyRoot = localConst.targetPath.length === 0 && root?.kind === "geometryProperty" &&
                      localConst.rootSpan.start === root.span.start && localConst.rootSpan.end === root.span.end &&
                      localConst.targetSpan.start === root.span.start && localConst.targetSpan.end === root.span.end;
                    const borrowedGeometry = direct && (role?.role === "index" || selectedPropertyRoot) && root?.kind === "geometryProperty" &&
                      root.forGroupOccurrenceTemplateElementId !== undefined
                      ? { root, elements: elementsById, proveMappedProperty: (node: TypedScalarExpression) => {
                          const borrowed = root.forGroupOccurrenceIndex;
                          if (!borrowed || node.kind !== "geometryProperty" ||
                              node.span.start < borrowed.span.start || node.span.end > borrowed.span.end) return false;
                          const indexed = node.geometryCollectionPropertyArgument?.target;
                          if (indexed?.kind !== "geometryCollectionIndex" || indexed.index?.kind !== "numberLiteral" ||
                              !Number.isSafeInteger(indexed.index.value) || indexed.index.value < 0) return false;
                          const collection = geometryCollectionNodesByValueId.get(indexed.collectionValueId);
                          const member = collection?.kind === "leaf" ? collection.targets[indexed.index.value] : undefined;
                          return member?.kind === "geometryValueMap" &&
                            member.occurrence.sourceStatementId === indexed.collectionValueId &&
                            member.occurrence.instancePath.length === 0 &&
                            member.occurrence.mappedMemberIndex === indexed.index.value &&
                            member.occurrence.runtimeGeneration === undefined;
                        } }
                      : root && literalTarget?.kind === "forGroupOccurrence" && literalTarget.index?.kind === "numberLiteral" &&
                          Number.isSafeInteger(literalTarget.index.value) && literalTarget.index.value >= 0
                        ? { root, elements: elementsById, literalTarget } : undefined;
                    expressionProbe = requestedReachIndex ? createLocalLoopExpressionProbe(localConst, "ordered", budget, requestedReachIndex, choiceMember, geometrySelection, borrowedGeometry) : undefined;
                    return expressionProbe?.capture;
                  }
                } : {}),
                onDeclared: (frame, value) => {
                  if (observedDeclaration?.iteration === frame.iterationIndex ||
                      frame.loopScopeId !== mutationOwner.scopeId || frame.iterationBindingId !== iterationBindingId) {
                    localLoopCapture.finish("aborted");
                    return;
                  }
                  observedDeclaration = { iteration: frame.iterationIndex, value };
                }
              }
            } : {}),
            onInspectionCommitted: (frame, context) => {
              if(seedInvocation)return; // Completed invocation is the terminal, not an occurrence commit.
              const binder = frame.read(iterationBindingId);
              const prepared = recordFieldWitness
                ? iterationRecordFieldOverrides?.[context.iterationIndex]?.get(recordFieldWitness.bindingId)
                : iterationValueOverrides?.[context.iterationIndex];
              if (frame.loopScopeId !== mutationOwner.scopeId || frame.iterationBindingId !== iterationBindingId ||
                  observedExit !== context.iterationIndex || frame.iterationIndex !== context.iterationIndex ||
                  binder !== (selectedCollectionLeaf && !recordFieldWitness && !geometryWitness ? prepared : context.iterationValue) ||
                  (recordFieldWitness && frame.read(recordFieldWitness.bindingId) !== prepared) ||
                  (geometryWitness && !isCurrentGeometryWitness(context.iterationIndex))) {
                localLoopCapture.finish("aborted");
                return;
              }
              if (collectOrderedGenerated) retainGeneratedReceipt(context.iterationIndex, generatedErrorsBeforeIteration);
              const witness = { route: "ordered", terminal: "committed" } as const;
              const member = memberFor(prepared);
              const position = context.iterationValue;
              if (member === "failed") {
                if (observeLocalRange && conditionRequest) conditionReceipt = undefined;
                localLoopCapture.retire(context.iterationIndex, position, witness, { kind: "failed" });
                expressionProbe = undefined;
                return;
              }
              if (observeLocalRange && conditionRequest) {
                retireCondition(localLoopCapture, context.iterationIndex, position, witness, member);
                return;
              }
              if(provenCarryPhase&&carryPhase){
                const observed=carryPhase.kind==="local"&&observedDeclaration?.iteration===context.iterationIndex?observedDeclaration.value:observedCarry;
                if(context.iterationIndex!==0||carryPhase.kind==="local"&&frame.read(localConst!.bindingId)!==observed||
                    carryPhase.kind==="next"&&frame.read(carryPhase.carryBindingId)!==observed) {
                  localLoopCapture.finish("aborted");return;
                }
                if(!observed)localLoopCapture.retire(0,position,witness,{kind:"unreached"});
                else if(observed.status!=="ok")localLoopCapture.retire(0,position,witness,{kind:"failed"});
                else if(observed.type.kind==="number"&&observed.value.kind==="number"&&Number.isFinite(observed.value.value))
                  localLoopCapture.retire(0,position,witness,{kind:"success",value:observed.value,nodes:1});
                else localLoopCapture.finish("aborted");
                return;
              }
              if (!provenConst || !localConst) {
                if (member?.kind === "choice" || member?.kind === "none") {
                  localLoopCapture.finish("aborted");
                  return;
                }
                localLoopCapture.retire(context.iterationIndex, position, witness,
                  { kind: "success", value: member ?? { kind: "number", value: position }, nodes: 1 }, member);
                return;
              }
              const observed = observedDeclaration?.iteration === context.iterationIndex ? observedDeclaration.value : undefined;
              if (frame.read(localConst.bindingId) !== observed) localLoopCapture.finish("aborted");
              else if (localConst.kind === "const-expression") {
                retireConstExpression(localLoopCapture, context.iterationIndex, position, witness, observed, expressionProbe, member);
              } else retireConstName(localLoopCapture, context.iterationIndex, position, witness, observed, member);
              expressionProbe = undefined;
            }
          } : {}),
          onIterationStart: startGeneratedIteration,
        ...(frameInputs || immutableForGroupPlan?.geometryCarries?.length || immutableForGroupPlan?.geometryCollectionCarries?.length ? {
          onIterationComplete: (frame, context, incomingBindings) => {
              if (frameInputs) {
                const values = new Map<BindingId, ScalarEvaluation>();
                for (const id of frameInputs) {
                  const value = frame.read(id);
                  if (value !== undefined && typeof value !== "number") values.set(id, value);
                }
                generatedInputValues.set(JSON.stringify([element.id, context.iterationIndex]), values);
              }
              return withGeometryBinder(iterationBindingId, geometryMemberAt(context.iterationIndex), () => {
                const carryLookup = (id: BindingId): ScalarEvaluation => {
                  const incoming = incomingBindings.get(id);
                  if (incoming) return incoming;
                  const value = frame.read(id);
                  return typeof value === "number"
                    ? { status: "ok", type: { kind: "number" }, value: { kind: "number", value } }
                    : value ?? scalarBindingLookupFor(ancestorIterationVariables)(id);
                };
                commitGeometryCollectionCarries(context.iterationIndex, carryLookup);
                return commitGeometryCarries(incomingBindings,context.iterationIndex);
              }, geometryMemberIsExplicitNone(context.iterationIndex));
            }
          } : {})
        }, (statement, context) => {
          if (statement.kind === "exit") {
            activeForGroupElementIdMap=childAncestorElementIdMap;
            if (localLoopCapture && statement.sourceOrder === mutationOwner.exitSourceOrder) observedExit = context.iterationIndex;
            return "completed";
          }
          if (expandedIteration !== context.iterationIndex) {
            expandedIteration = context.iterationIndex;
            generatedByTemplateId = new Map();
            rowByTemplateId = new Map();
            const expanded = expandForGroupIteration({
              elements,
              forGroup: forGroupElement,
              templateForGroupId: sourceElement?.id,
              iterationIndex: context.iterationIndex,
              variableValue: context.iterationValue,
              iterationBindingId,
              ...(iterationValueOverrides?.[context.iterationIndex] !== undefined
                ? { scalarValueOverride: iterationValueOverrides[context.iterationIndex] }
                : {}),
              ancestorElementIdMap,
              ancestorOccurrencePath
            });
            childAncestorIterationVariables = [...ancestorIterationVariables, expanded.iterationVariable];
            childAncestorElementIdMap = new Map(ancestorElementIdMap);
            childAncestorOccurrencePath = expanded.occurrencePath;
            for (const generatedElement of expanded.generatedElements) {
              const templateElementId = expanded.templateElementIdByGeneratedId.get(generatedElement.id);
              if (templateElementId && ownedTemplateIds.has(templateElementId)) {
                generatedByTemplateId.set(templateElementId, generatedElement);
                childAncestorElementIdMap.set(templateElementId, generatedElement.id);
              }
            }
            for (const row of expanded.rows) {
              if (ownedTemplateIds.has(row.templateElementId)) rowByTemplateId.set(row.templateElementId, row);
            }
          }
          const generatedElement = generatedByTemplateId.get(statement.templateElementId!);
          const templateElement = elementsById.get(statement.templateElementId!);
          if (!generatedElement || !templateElement) return "completed";
          const row = rowByTemplateId.get(templateElement.id);
          if (row) publishGeneratedRow(row);
          if(pendingScopedOrdinalConsumers.has(generatedElement.id)||moduleDemand&&computedGeometry.has(generatedElement.id))return "completed";
          if(moduleDemand&&!moduleDemand.allowsGenerated((sourceElement??element).id,templateElement.id,context.iterationIndex,childAncestorOccurrencePath,forGroupGeneratedRows,carryRuntimeOwner,frame))return "completed";
          if(moduleDemand?.nestedFrameReceipts(templateElement.id,childAncestorOccurrencePath,forGroupGeneratedRows,conditionalBranchSelections,
            expression=>evaluateOccurrenceIndexForEvaluation(expression,statement.sourceOrder,scalarBindingLookupFor(childAncestorIterationVariables))))return "completed";
          admitGeneratedRuntimeElement(generatedElement,templateElement,element);
          if(context.frame){
            const ownController=templateElement.type==="conditionalGroup"?conditionalOwnerByTemplate.get(templateElement.id):undefined;
            const frontier=retainedFrontier(`element:${templateElement.id}`,childAncestorElementIdMap,childAncestorOccurrencePath,context.frame,statement.sourceOrder,[],undefined,ownController);
            if(frontier){
              const retained=linearMutationResolver.retainOrderedFrame(context.frame,frontier.selection);
              const lexicalGeometry=captureRetainedLexicalGeometry(childAncestorOccurrencePath);
              const variables=childAncestorIterationVariables,ids=childAncestorElementIdMap,path=childAncestorOccurrencePath;
              const ordinal=context.iterationIndex,member=geometryMemberAt(ordinal),none=geometryMemberIsExplicitNone(ordinal);
              pendingScopedOrdinalConsumers.add(generatedElement.id);
              retainedScopedOrdinalEvents.retain(retainedElementKey(generatedElement.id),{wait:frontier.waits[0]!,waits:frontier.waits,
                dependencies:frontier.dependencies,run:(_receipt,quiescent)=>{
                  pendingScopedOrdinalConsumers.delete(generatedElement.id);
                  if(quiescent){
                    errors.push(geometryError(generatedElement,`${generatedElement.name} の geometry collection index を評価できません。(evaluation-collection-index-unavailable)`));
                    failedElementIds.add(generatedElement.id);completedElementIds.add(generatedElement.id);return;
                  }
                  retainedInputs(retained,frontier);
                  const previous=resumingRetainedGeneratedEvent;resumingRetainedGeneratedEvent=true;
                  try{linearMutationResolver.withRetainedOrderedFrame(retained,()=>withRetainedLexicalGeometry(lexicalGeometry,()=>withGeometryBinder(iterationBindingId,member,()=>{
                    const errorStart=errors.length;
                    evaluateRuntimeElement(generatedElement,templateElement,variables,ids,path);
                    attributeGeneratedControlErrors(errorStart,generatedElement,templateElement.id);
                  },none)));}finally{resumingRetainedGeneratedEvent=previous;}
                }});
              return "completed";
            }
          }
          withGeometryBinder(iterationBindingId, geometryMemberAt(context.iterationIndex), () => {
            const errorStart = errors.length;
            const previousTrace = conditionEvaluationTraces.get(generatedElement.id);
            evaluateGeneratedDrawable(
              generatedElement,
              templateElement,
              childAncestorIterationVariables,
              childAncestorElementIdMap,
              childAncestorOccurrencePath
            );
            attributeGeneratedControlErrors(errorStart, generatedElement, templateElement.id);
            if(templateElement.type==="conditionalGroup"&&conditionEvaluationTraces.get(generatedElement.id)!==previousTrace){
              frameSelections.set(templateElement.id,conditionalGroupStates.get(generatedElement.id)!);
              frameDirty=true;
            }
            if(!nestedCarryReplayRequested)evaluateReadyTransformationRecipes(childAncestorElementIdMap, scalarBindingLookupFor(childAncestorIterationVariables));
          }, geometryMemberIsExplicitNone(context.iterationIndex));
          return nestedCarryReplayRequested?"stopped":"completed";
        });
        // Ordered scalar declarations run before their generated drawable.
        // Keep the same active member for the whole iteration, including Exit.
        if(!ancestorOccurrencePath.length)nestedCarryReplayRequested=false;
        const outcome = withIterationRecord(() => hasGeometryMembers()
          ? withGeometryBinder(iterationBindingId, undefined, runOrderedForGroup)
          : runOrderedForGroup());
        const completion = outcome === "completed" ? "complete" : "aborted";
        if (observeLocalRange && conditionRequest) {
          conditionFrame = undefined;
          conditionReceipt = undefined;
        }
        if (batchMember) {
          const result = localLoopCapture?.finish(completion);
          if (batchMember.ancestor?.ownerId === sourceForGroup.id) {
            if (siblingBatchOuter === sourceForGroup.id) activeSiblingBatch = undefined;
            else {
              activeBatchNested?.retire(result);
              activeBatchNested = undefined;
            }
          }
        } else if (localLoopCapture && (nestedPath || localLoopInvocations === 1)) {
          localLoopInspectionResult = localLoopCapture.finish(completion);
        }
        if (outcome === "stopped") {
          if(moduleDemand&&(moduleDemand.isSparseTemplate(sourceForGroup.id)||moduleDemand.hasOrdinaryCarryPhases(sourceForGroup.id))){
            nestedCarryReplayRequested=true;deferredCarryOwners.add(element.id);
            if(!ancestorOccurrencePath.length){pendingElements.unshift(element);nestedCarryReplayRequested=false;}
          }
          return;
        }
        return;
      }

      const ownedTemplateIds = new Set(
        forGroupOwnedTemplateElements(elements, (sourceElement ?? element).id).map((templateElement) => templateElement.id)
      );

      const numericRecordFieldIds = forGroupElement.iterationRecordProjection
        ? new Set(forGroupElement.iterationRecordProjection.fields.filter((field) => field.type.kind === "number").map((field) => field.bindingId))
        : undefined;
      const localLoopCapture = beginLocalLoopCapture("generic");
      const collectGenerated = admittedGenerated?.ownerElementId === element.id &&
        admittedGenerated.iterationBindingId === iterationBindingId && localLoopCapture;
      const evaluateGeneratedDrawable = collectGenerated && observeGeneratedDrawable
        ? observeGeneratedDrawable(collectGenerated) : evaluateRuntimeElement;
      const evaluateGeneratedIteration: typeof withGeometryBinder = collectGenerated ? (id, member, run, explicitNone) => {
        const iterationErrors = errors.length;
        const result = withGeometryBinder(id, member, run, explicitNone);
        // Receipt is still provisional: final publication joins the collector's
        // actual retired row with the surviving point.
        retainGeneratedReceipt(pendingGenerated?.ordinal ?? -1, iterationErrors);
        return result;
      } : withGeometryBinder;
      if(!ancestorOccurrencePath.length)nestedCarryReplayRequested=false;
      for (const [iterationIndex, variableValue] of iterationValues.entries()) {
        resetLazyGeometryFrame(mutationOwner?.ownerStatementId ?? sourceForGroup.id, true);
        const { generatedElements, rows, templateElementIdByGeneratedId, iterationVariable, occurrencePath } = expandForGroupIteration({
          elements,
          forGroup: element,
          templateForGroupId: sourceElement?.id,
          iterationIndex,
          variableValue,
          iterationBindingId,
          ...(iterationValueOverrides?.[iterationIndex] !== undefined
            ? { scalarValueOverride: iterationValueOverrides[iterationIndex] }
            : {}),
          ancestorElementIdMap,
          ancestorOccurrencePath
        });
        const recordFields = iterationRecordFieldOverrides?.[iterationIndex];
        const numericRecordFields = readOptionalRecordFields?.(iterationIndex) ?? (numericRecordFieldIds && recordFields
          ? new Map([...recordFields].filter(([id]) => numericRecordFieldIds.has(id)))
          : undefined);
        const childAncestorIterationVariables = [...ancestorIterationVariables,
          numericRecordFields?.size ? { ...iterationVariable, numericRecordFields } : iterationVariable
        ];
        const childAncestorElementIdMap = new Map(ancestorElementIdMap);
        for (const [generatedId, templateElementId] of templateElementIdByGeneratedId) {
          if (ownedTemplateIds.has(templateElementId)) childAncestorElementIdMap.set(templateElementId, generatedId);
        }
        for (const row of rows) {
          if (ownedTemplateIds.has(row.templateElementId)) publishGeneratedRow(row);
        }
        let peekSelectedBinding: ((bindingId: BindingId) => ScalarEvaluation | undefined) | undefined;
        const expressionBudget = localLoopCapture && provenConst && localConst?.kind === "const-expression"
          ? localLoopCapture.budgetForNext() : undefined;
        const expressionProbe = reachIndex && localLoopCapture && provenConst && localConst?.kind === "const-expression"
          ? createLocalLoopExpressionProbe(localConst, "generic", expressionBudget, reachIndex, choiceMember, geometrySelection) : undefined;
        if (localLoopCapture && provenConst) {
          localRangeFrameObservers?.set(childAncestorIterationVariables, {
            ...(expressionProbe ? { capture: expressionProbe.capture } : {}),
            onStableCache: peek => { peekSelectedBinding = peek; }
          });
        }
        let checkedGeometryMember = false;
        withIterationRecord(() => {
          installIterationBindings(iterationIndex);
          evaluateGeneratedIteration(iterationBindingId, geometryMemberAt(iterationIndex), () => {
            const selections = new Map<ElementId,"then"|"else"|null>();
            const projectFrame = ()=>moduleDemand?.ordinaryFrame(sourceForGroup.id,ownedTemplateIds,conditionalBranchSelections,
              (expression,consumerSourceOrder)=>evaluateOccurrenceIndexForEvaluation(expression,consumerSourceOrder??sourceOrder,scalarBindingLookupFor(childAncestorIterationVariables)),
              id=>selections.get(id),{owner:carryRuntimeOwner,ordinal:iterationIndex});
            let frame=projectFrame();
            // Revisit the canonical source-ordered list only after a receipt
            // extends demand. Already attempted ordinary/sparse elements
            // remain retired; pending children have not run.
            const attempted=new Set<ElementId>();
            for (let cursor=0;cursor<generatedElements.length;cursor++) {
              const generatedElement=generatedElements[cursor]!;
              if(attempted.has(generatedElement.id)||pendingScopedOrdinalConsumers.has(generatedElement.id))continue;
              const templateElementId = templateElementIdByGeneratedId.get(generatedElement.id);
              if (!templateElementId || !ownedTemplateIds.has(templateElementId)||
                (moduleDemand&&(!moduleDemand.allowsGenerated((sourceElement??element).id,templateElementId,iterationIndex,occurrencePath,forGroupGeneratedRows,carryRuntimeOwner,frame)||computedGeometry.has(generatedElement.id)))) continue;
              attempted.add(generatedElement.id);
              const templateElement = elementsById.get(templateElementId);
              if(moduleDemand?.nestedFrameReceipts(templateElementId,occurrencePath,forGroupGeneratedRows,conditionalBranchSelections,
                expression=>evaluateOccurrenceIndexForEvaluation(expression,sourceOrder,scalarBindingLookupFor(childAncestorIterationVariables))))continue;
              admitGeneratedRuntimeElement(generatedElement,templateElement,element);
              const errorStart = errors.length;
              const previousTrace = conditionEvaluationTraces.get(generatedElement.id);
              evaluateGeneratedDrawable(
                generatedElement,
                templateElement,
                childAncestorIterationVariables,
                childAncestorElementIdMap,
                occurrencePath
              );
              attributeGeneratedControlErrors(errorStart, generatedElement, templateElementId);
              if(templateElement?.type==="conditionalGroup"&&conditionEvaluationTraces.get(generatedElement.id)!==previousTrace){
                selections.set(templateElementId,conditionalGroupStates.get(generatedElement.id)!);
                frame=projectFrame();
                if(frame)cursor=-1;
              }
              if(nestedCarryReplayRequested)break;
              evaluateReadyTransformationRecipes(childAncestorElementIdMap, scalarBindingLookupFor(childAncestorIterationVariables));
            }
            if(nestedCarryReplayRequested)return;
            commitGeometryCollectionCarries(iterationIndex, scalarBindingLookupFor(childAncestorIterationVariables));
            commitGeometryCarries();
            if (localLoopCapture && geometryWitness) checkedGeometryMember = isCurrentGeometryWitness(iterationIndex);
          }, geometryMemberIsExplicitNone(iterationIndex));
        });
        if(nestedCarryReplayRequested){
          if(provenConst&&localConst)localRangeFrameObservers?.delete(childAncestorIterationVariables);
          break;
        }
        if (localLoopCapture) {
          if (geometryWitness && !checkedGeometryMember) localLoopCapture.finish("aborted");
          const witness = { route: "generic", terminal: "retired" } as const;
          const member = memberFor(iterationVariable.scalarValueOverride);
          if (provenConst && localConst) localRangeFrameObservers?.delete(childAncestorIterationVariables);
          if (member === "failed") {
            if (observeLocalRange && conditionRequest) conditionReceipt = undefined;
            localLoopCapture.retire(iterationIndex, iterationVariable.value, witness, { kind: "failed" });
          } else if (observeLocalRange && conditionRequest) {
            retireCondition(localLoopCapture, iterationIndex, iterationVariable.value, witness, member);
          } else if (provenConst && localConst) {
            const observed = peekSelectedBinding?.(localConst.bindingId);
            if (localConst.kind === "const-expression") {
              retireConstExpression(localLoopCapture, iterationIndex, iterationVariable.value, witness, observed, expressionProbe, member);
            } else retireConstName(localLoopCapture, iterationIndex, iterationVariable.value, witness, observed, member);
          } else if (member?.kind === "choice" || member?.kind === "none") {
            localLoopCapture.finish("aborted");
          } else localLoopCapture.retire(iterationIndex, iterationVariable.value, witness,
            { kind: "success", value: member ?? { kind: "number", value: iterationVariable.value }, nodes: 1 }, member);
        }
      }
      if (observeLocalRange && conditionRequest) {
        conditionFrame = undefined;
        conditionReceipt = undefined;
      }
      if (localLoopCapture && (nestedPath || localLoopInvocations === 1)) localLoopInspectionResult = localLoopCapture.finish(nestedCarryReplayRequested?"aborted":"complete");
      if(nestedCarryReplayRequested){
        deferredCarryOwners.add(element.id);
        if(!ancestorOccurrencePath.length){pendingElements.unshift(element);nestedCarryReplayRequested=false;}
      }
      return;
    }

    if (isContainerElement(element)) {
      return;
    }


    // Bound properties live on the template statement/element, not on a
    // forGroup-generated clone's own synthetic id - look up by the template
    // id (sourceElement) when this is a generated instance, so every
    // iteration sees the same resolved value uniformly (boolean/choice
    // bindings never vary per iteration; that is loop-mutation territory,
    // out of scope here).
    const propertyEntries = propertyBindingEntriesByElementId?.get((sourceElement ?? element).id);
    const propertyBindingEntriesForElement = visibleEntry || enabledEntry
      ? propertyEntries?.filter(entry =>
          (!visibleEntry || entry.parameterKey !== "visible") &&
          (!enabledEntry || entry.parameterKey !== "enabled"))
      : propertyEntries;
    let elementToEvaluate: CadElement = element;
    if (propertyBindingEntriesForElement?.length) {
      const materialized = materializePropertyBoundElement(
        element,
        propertyBindingEntriesForElement,
        lookupBinding,
        resolveScalarGeometryProperty,
        selectedProperty&&inspection?{
          frame:(entry,node)=>selectedProperty.sourceKind==="expression"&&entry.parameterKey===selectedProperty.parameterKey&&
            entry.expectedType.kind===drawablePropertyInspectionType(selectedProperty.parameterKey)
            ?inspection.frame({elementId:element.id,parameterKey:entry.parameterKey},node):undefined,
          applied:(entry,value,frame)=>{
            if(entry.parameterKey!==selectedProperty.parameterKey)return;
            propertyObservationCount++;
            if(entry.expectedType.kind!==drawablePropertyInspectionType(selectedProperty.parameterKey))return;
            if(selectedProperty.sourceKind==="binding"&&!entry.expression&&entry.bindingId===selectedProperty.bindingId)
              inspectedProperty={value};
            else if(selectedProperty.sourceKind==="expression"&&frame)inspectedProperty={frame,value};
          }
        }:undefined,collectionLookupsForEvaluation(sourceOrder,lookupBinding).lookupLoopMember
      );
      if (!materialized.ok) {
        errors.push(materialized.error);
        return;
      }
      elementToEvaluate = materialized.element;
      runtimeElementsById.set(elementToEvaluate.id, elementToEvaluate);
    }

    // Task 27: the bare/compound `text.text` property case is materialized
    // through its remaining dedicated physical route, chained onto whatever
    // common property materialization already happened.
    const textPropertyBindingEntriesForElement = textPropertyBindingEntriesByElementId?.get((sourceElement ?? element).id);
    if (textPropertyBindingEntriesForElement?.length) {
      const materialized = materializePropertyBoundElement(
        elementToEvaluate,
        textPropertyBindingEntriesForElement,
        lookupBinding,
        resolveScalarGeometryProperty,undefined,collectionLookupsForEvaluation(sourceOrder,lookupBinding).lookupLoopMember
      );
      if (!materialized.ok) {
        errors.push(materialized.error);
        return;
      }
      elementToEvaluate = materialized.element;
      runtimeElementsById.set(elementToEvaluate.id, elementToEvaluate);
    }

    // Task 27: a compiled TextTemplateAst for a quoted text value
    // (`"...{...}..."`) - looked up by the template id, same as bound
    // properties above, so every forGroup iteration resolves the same
    // template.
    const textTemplateForElement = textTemplateEntriesByElementId?.get((sourceElement ?? element).id);

    const geometryInputTargetsForElement = options.geometryInputTargetsByElementId?.get((sourceElement ?? element).id);
    const finishDrawable=()=>{
    let materializedGeometryInputTargets: ReadonlyMap<string, GeometryInputTarget | readonly GeometryInputTarget[]> | undefined;
    if (geometryInputTargetsForElement) {
      const geometrySourceOrder = options.scalarExecutionPositionByElementId?.get(element.id) ??
        options.sourceExecutionPositionByElementId?.get(element.id) ??
        sourceOrder;
      const materialized = materializeGeometryInputTargets(elementToEvaluate, geometryInputTargetsForElement, geometrySourceOrder, lookupBinding);
      if (!materialized) return;
      elementToEvaluate = materialized.element;
      materializedGeometryInputTargets = materialized.targets;
      runtimeElementsById.set(elementToEvaluate.id, elementToEvaluate);
    }

    elementToEvaluate = materializeStageResolvedReferences(
      elementToEvaluate,
      localVariables.localVariableValues,
      localVariables.localVariableNames
    ) as CadElement;
    runtimeElementsById.set(elementToEvaluate.id, elementToEvaluate);

    // Literal fields have no runtime binding entry. Observe the committed
    // value at this actual drawable invocation, not the compiler's default
    // or a later geometry-derived guess. For bound fields corroborate the
    // exact value already observed by the property producer.
    let propertyAtConsumer:{frame?:ScalarInspectionFrame;value:ScalarEvaluation}|undefined;
    if(selectedProperty){
      const type=drawablePropertyInspectionType(selectedProperty.parameterKey);
      const raw=getParameterValue(elementToEvaluate,selectedProperty.parameterKey);
      const value=typeof raw==="boolean"?{kind:"boolean" as const,value:raw}:typeof raw==="string"?{kind:"string" as const,value:raw}:undefined;
      if(value?.kind===type){
        if(selectedProperty.sourceKind==="literal"&&propertyObservationCount===0&&
          !propertyBindingEntriesForElement?.some(entry=>entry.parameterKey===selectedProperty.parameterKey)&&inspection?.canObserveLiteral())
          propertyAtConsumer={value:{status:"ok",type:{kind:type},value}};
        else if(selectedProperty.sourceKind!=="literal"&&propertyObservationCount===1&&inspectedProperty?.value.status==="ok"&&
          inspectedProperty.value.type.kind===type&&inspectedProperty.value.value.kind===type&&
          Object.is(inspectedProperty.value.value.value,value.value))propertyAtConsumer=inspectedProperty;
      }
    }
    const mutationTargetIds = geometryMutationTargetIds(elementToEvaluate);
    const errorCountBeforeElementEvaluation = errors.length;
    const selectedRawText = uniqueTextRawRoot && textRawSelector && element === textRawRoot &&
      !sourceElement && !ancestorOccurrencePath.length &&
      textRawSelector.mode === (linearMutationEnabled ? "ordered" : "ordinary") && textTemplateForElement && ++textRawAttempts === 1
      ? textRawSelector : undefined;
    const previousRawGeometry = selectedRawText ? computedGeometry.get(element.id) : undefined;
    let rawReceipt: Omit<NonNullable<typeof textRawTerminal>,"geometry"> | undefined;
    evaluateRuntimeDrawable(elementToEvaluate, {
      computedGeometry,
      consumedGeometryInputs,
      resolveGeometrySnapshot: selectedTransformationGeometry,
      computedGeometryValues,
      elementsById: runtimeElementsById,
      errors,
      warnings,
      disabledByGroupId,
      localVariables,
      elements: runtimeElements,
      ...(selectedCoordinate?.ownerKind === "drawableNumericLiteral" && canObserveLiteral
        ? { observeLiteralNumericParameter: {
            key: selectedCoordinate.parameterKey,
            applied: (value: number) => { inspectedLiteral = value; }
          } }
        : {}),
      ...(materializedGeometryInputTargets
        ? { geometryInputTargets: materializedGeometryInputTargets }
        : {}),
      ...(selectedRawText ? { observeRawTextNumeric: { selector: selectedRawText,
        record: (reduction: { span: { start:number;end:number }; value:number }, root:number) => {
          rawReceipt = { ...reduction, root };
        }
      } } : {}),
      ...(textTemplateForElement
        ? {
            textTemplate: textTemplateForElement,
            resolveScalarBinding: ancestorIterationVariables.length > 0 ? lookupBinding : resolveScalarBindingForText,
            resolveScalarGeometryProperty,
            resolveScalarGeometryTarget: target => resolveGeometryTargetForEvaluation(target, sourceOrder, lookupBinding),
            textTemplateCollectionLookups: collectionLookupsForEvaluation(sourceOrder),
            serviceTextGeometryDemand: geometryRuntime.serviceGeometryDemand
          }
        : {})
    }, { mirrorCopyPreviews });
    if (errors.length > errorCountBeforeElementEvaluation) {
      // A terminal evaluation error completes the attempt but must not leave
      // partially constructed geometry available to Module snapshots or later
      // consumers. Disabled and inactive descendants use their existing
      // terminal paths above.
      computedGeometry.delete(elementToEvaluate.id);
    }
    if (selectedRawText && rawReceipt && errors.length === errorCountBeforeElementEvaluation) {
      const geometry = computedGeometry.get(elementToEvaluate.id);
      if (geometry?.kind === "text" && geometry !== previousRawGeometry && !previousRawGeometry) textRawTerminal = { ...rawReceipt, geometry };
    }
    if ((inspectedCoordinate || inspectedLiteral !== undefined) && errors.length === inspectionErrorCount) {
      const geometry = computedGeometry.get(elementToEvaluate.id);
      if (geometry && geometry.kind === (elementToEvaluate.type === "text" ? "text" : "point") &&
          geometry !== previousInspectedGeometry) {
        if (inspectedCoordinate) {
          inspection?.accept(inspectedCoordinate.frame, true);
          publishedDrawableInspection = inspectedCoordinate.value;
        } else if (inspectedLiteral !== undefined) {
          publishedDrawableInspection = { status: "ok", type: { kind: "number" },
            value: { kind: "number", value: inspectedLiteral } };
        }
      }
    }
    if(selectedProperty&&propertyAtConsumer&&errors.length===inspectionErrorCount){
      const geometry=computedGeometry.get(elementToEvaluate.id);
      if(geometry&&geometry.elementId===elementToEvaluate.id&&geometry!==previousInspectedGeometry&&
        geometry.kind===(selectedProperty.parameterKey==="sourcePath"?"image":"offsetLine")){
        if(propertyAtConsumer.frame)inspection?.accept(propertyAtConsumer.frame,true);
        publishedDrawableInspection=propertyAtConsumer.value;
      }
    }
    if (mutationTargetIds.length > 0 && errors.length === errorCountBeforeElementEvaluation) {
      geometryMutationExecutions.push({
        mutationElementId: elementToEvaluate.id,
        targetElementIds: mutationTargetIds
      });
    }
    if (!preMutationGeometry.has(elementToEvaluate.id)) {
      const geometry = computedGeometry.get(elementToEvaluate.id);
      if (geometry) preMutationGeometry.set(elementToEvaluate.id, structuredClone(geometry));
    }
    if (!baseTransformationGeometry.has(elementToEvaluate.id)) {
      const geometry = computedGeometry.get(elementToEvaluate.id);
      if (geometry) baseTransformationGeometry.set(elementToEvaluate.id, structuredClone(geometry));
    }
    };
    // Retain the prepared immutable source leaf before it enters geometry
    // target materialization. All authored numeric/property work has run once.
    // This initial route requires one direct source target and no further
    // scalar/collection/binder consumers in the remaining construction.
    const singleTarget=geometryInputTargetsForElement?.size===1?[...geometryInputTargetsForElement][0]:undefined;
    const candidate=singleTarget?.[1];
    if(!isContainerElement(elementToEvaluate)&&elementToEvaluate.type!=="text"&&geometryMutationTargetIds(elementToEvaluate).length===0&&candidate&&
      !Array.isArray(candidate)&&"kind" in candidate&&candidate.kind==="forGroupOccurrence"&&candidate.index===null&&
      !(elementToEvaluate.type==="materializedLine"&&singleTarget?.[0]==="source"&&(candidate.geometryType==="line"||candidate.geometryType==="path")&&candidate.pointKey===undefined)&&
      !textTemplateForElement&&ancestorOccurrencePath.length){
      const order=options.scalarExecutionPositionByElementId?.get(element.id)??options.sourceExecutionPositionByElementId?.get(element.id)??sourceOrder;
      const roster=generatedOrdinalRoster(candidate.templateElementId,forGroupGeneratedRows,elementsById,ancestorElementIdMap);
      const wait=roster&&candidate.targetSourceOrder<order&&pendingScopedOrdinal(roster,candidate.templateElementId,scopedGeneratedExpectedCounts,id=>computedGeometry.has(id)||pendingScopedOrdinalConsumers.has(id));
      if(wait){
        pendingScopedOrdinalConsumers.add(element.id);
        retainedScopedOrdinalEvents.retain(retainedElementKey(element.id),{wait,dependencies:pendingScopedOrdinalConsumers.has(wait.producer)?[retainedElementKey(wait.producer)]:[],run:receipt=>{
          const previous=activeForGroupElementIdMap;
          const restore=generatedReadAvailability?.enter("element",element.id);
          const owner=actualReads?.owner;
          if(actualReads)actualReads.owner=`element:${element.id}`;
          activeForGroupElementIdMap=ancestorElementIdMap;
          try{
            const current=generatedOrdinalRoster(candidate.templateElementId,forGroupGeneratedRows,elementsById,ancestorElementIdMap);
            if(receipt.kind==="complete"&&receipt.count===1&&current?.rows.length===1&&current.rows[0]?.generatedElementId===wait.producer&&computedGeometry.has(wait.producer)){
              finishDrawable();
            }else errors.push(geometryError(element,`${element.name} の geometry collection index を評価できません。(evaluation-collection-index-unavailable)`));
          }finally{
            activeForGroupElementIdMap=previous;
            if(actualReads)actualReads.owner=owner;
            restore?.();
            pendingScopedOrdinalConsumers.delete(element.id);
            if(errors.some(error=>error.elementId===element.id))failedElementIds.add(element.id);
            completedElementIds.add(element.id);
            captureReadyModuleInstanceBases();
          }
        }});
        return;
      }
    }
    finishDrawable();
    } finally {
      if (!deferredCarryOwners.delete(element.id)&&!pendingScopedOrdinalConsumers.has(element.id)) {
        if (errors.some((error) => error.elementId === element.id)) failedElementIds.add(element.id);
        completedElementIds.add(element.id);
        captureReadyModuleInstanceBases();
      }
      if (actualReads) actualReads.owner = previousOwner;
      restoreGeneratedReadConsumer?.();
      activeForGroupElementIdMap=previousFrameElementIds;
    }
  };

  // Recipe order is authored order within each owner/branch. Readiness is
  // dependency-driven, so unrelated declaration positions cannot force a
  // recipe to run before its construction or prior stage exists.
  const recipeList = [...(options.transformationRecipes ?? [])];
  const pendingTransformationRecipes = new Set(recipeList.map((_, index) => index));
  const completedTransformationRecipeIndices = new Set<number>();
  const completedTransformationTargets = new Map<number, Set<ElementId>>();
  const transformationPlanByRecipeIndex = new Map(
    transformationDependencyPlans.map((plan) => [plan.recipeIndex, plan])
  );
  const generatedOwnerIds = new Set(
    elements
      .filter((element) => {
        let parentId = element.parentGroupId;
        const visited = new Set<ElementId>();
        while (parentId && !visited.has(parentId)) {
          visited.add(parentId);
          const parent = elementsById.get(parentId);
          if (!parent) return false;
          if (isForGroupElement(parent)) return true;
          parentId = parent.parentGroupId;
        }
        return false;
      })
      .map((element) => element.id)
  );

  type RuntimeRecipeTarget = TransformationTargetSelector & { runtimeOwnerId: ElementId };

  const recipeError = (
    recipe: TransformationRecipe,
    target: TransformationTargetSelector,
    message: string
  ) => errors.push({
    elementId: recipe.id,
    elementName: recipe.construction,
    missingDependencyId: target.ownerId,
    missingDependencyName: target.source,
    message
  });

  const runtimeTargetsFor = (
    recipe: TransformationRecipe,
    target: TransformationTargetSelector,
    scope?: ReadonlyMap<ElementId, ElementId>
  ): RuntimeRecipeTarget[] => {
    const rows = forGroupGeneratedRows.filter((row) => row.templateElementId === target.ownerId);
    if (target.occurrenceIndex !== undefined) {
      const occurrenceIndex = Number(target.occurrenceIndex);
      const row = Number.isInteger(occurrenceIndex) && occurrenceIndex >= 0 ? rows[occurrenceIndex] : undefined;
      if (!row) {
        if (scope) return [];
        recipeError(recipe, target, `generated occurrence「${target.source}」はこの評価位置では利用できません。`);
        return [];
      }
      return scope && scope.get(target.ownerId) !== row.generatedElementId ? [] : [{ ...target, runtimeOwnerId: row.generatedElementId }];
    }
    if (generatedOwnerIds.has(target.ownerId)) {
      // Bulk selection of a generated owner is deliberately a no-op when the
      // owner produced no rows; it never falls back to the template geometry.
      return rows.filter(row => !scope || scope.get(target.ownerId) === row.generatedElementId)
        .map((row) => ({ ...target, runtimeOwnerId: row.generatedElementId }));
    }
    return [{ ...target, runtimeOwnerId: target.ownerId }];
  };

  const transformationSyntheticElement = (
    recipe: TransformationRecipe,
    targets: readonly RuntimeRecipeTarget[],
    scope?: ReadonlyMap<ElementId, ElementId>
  ): CadElement => {
    const base = { id: recipe.id, name: recipe.construction, activity: "visible" as const };
    switch (recipe.operation.kind) {
      case "edge":
        return {
          ...base,
          type: "edge",
          endpoint1: { lineId: targets[0]!.runtimeOwnerId, endpointKey: targets[0]!.endpointKey! },
          endpoint2: { lineId: targets[1]!.runtimeOwnerId, endpointKey: targets[1]!.endpointKey! },
          intersectionIndex: recipe.operation.intersectionIndex
        };
      case "extend":
        return {
          ...base,
          type: "extendTrim",
          endpoint: { lineId: targets[0]!.runtimeOwnerId, endpointKey: targets[0]!.endpointKey! },
          point: recipe.operation.point
        };
      case "move":
        return {
          ...base,
          type: "move",
          startPoint: recipe.operation.startPoint,
          ...(recipe.operation.endPoint === undefined ? {} : { endPoint: recipe.operation.endPoint }),
          scale: recipe.operation.scale,
          angleDeg: recipe.operation.angleDeg,
          mirrorX: recipe.operation.mirrorX,
          baseLineIds: targets.map((target) => target.runtimeOwnerId)
        };
      case "mirrorMove": {
        // The recipe still names the authored axis points. Its active frame
        // proves the runtime identities; points outside it stay unchanged.
        const axisInFrame = (axis: PointAnchor): PointAnchor => {
          const generatedId = axis.mode === "reference" ? scope?.get(axis.pointId) : undefined;
          return axis.mode === "reference" && generatedId ? { ...axis, pointId: generatedId } : axis;
        };
        return {
          ...base,
          type: "symmetricMove",
          axisPoint1: axisInFrame(recipe.operation.axisPoint1),
          axisPoint2: axisInFrame(recipe.operation.axisPoint2),
          baseLineIds: targets.map((target) => target.runtimeOwnerId)
        };
      }
      case "reverse":
        return { ...base, type: "pathReverse", targetLineId: targets[0]!.runtimeOwnerId };
    }
  };

  const transformationTargetInput = (target: RuntimeRecipeTarget): ComputedGeometry | undefined => {
    const path = target.stagePath;
    if (path.length === 0 || (path.length === 1 && path[0] === "final")) return computedGeometry.get(target.runtimeOwnerId);
    if (path.length === 1 && path[0] === "base") return baseTransformationGeometry.get(target.runtimeOwnerId);
    return transformationStageGeometry.get(transformationStageKey(target.runtimeOwnerId, undefined, path));
  };

  // An inactive recipe publishes exactly the same checkpoints as an active
  // one, but with its input instead of reading arguments or invoking a kernel.
  const lastPublication = new Map<ElementId, string>();
  const publishTransformationTarget = (
    recipe: TransformationRecipe, recipeIndex: number, target: RuntimeRecipeTarget, output: ComputedGeometry,
    observe?: (key: string, geometry: ComputedGeometry) => void
  ) => {
    const invocation = actualReads?.owner;
    if (actualReads && invocation && !target.stagePath.length) {
      lastPublication.set(target.runtimeOwnerId, invocation);
      actualReads.within(ActualReads.stageEndpoint(target.runtimeOwnerId), () => actualReads.read(invocation));
    }
    const publish = (stagePath: readonly string[], observable = true) => {
      const key = transformationStageKey(target.runtimeOwnerId, undefined, stagePath);
      const geometry = structuredClone(output);
      transformationStageGeometry.set(key, geometry);
      if (invocation) actualReads?.within(`geometry-stage:${key}`, () => actualReads.read(invocation));
      if (observable) observe?.(key, geometry);
    };
    if (recipe.stageName) {
      const alias = `$recipe-prefix:${recipe.id}`;
      if (target.stagePath.length === 0 && transformationPlanByRecipeIndex.get(recipeIndex)?.outputStages.some(
        stage => stage.ownerId === target.ownerId && stage.stagePath.length === 1 && stage.stagePath[0] === alias
      )) publish([alias]);
      publish([...target.stagePath, recipe.stageName]);
      publish([...target.stagePath, recipe.stageName, "final"], isLineLikeGeometry(output));
    } else if (target.stagePath.length > 0) {
      publish([...target.stagePath, "final"], false);
    }
  };

  const executeTransformationInvocation = (
    recipe: TransformationRecipe,
    recipeIndex: number,
    targets: readonly RuntimeRecipeTarget[],
    bindingLookup = scalarBindingResolver?.resolveBinding ?? (() => unavailableScalarBinding()),
    scope?: ReadonlyMap<ElementId, ElementId>
  ) => {
    const selected = transformationInspection?.recipeId === recipe.id ? transformationInspection : undefined;
    const firstSelectedAttempt = selected ? inspection?.beginTransformationAttempt(recipe.id) : false;
    if (selected) committedTransformationInspection = undefined;
    if (targets.length === 0) return;
    const inputByRuntimeId = new Map<ElementId, ComputedGeometry>();
    for (const target of targets) {
      const input = transformationTargetInput(target);
      if (!input) {
        recipeError(recipe, target, `transformation target「${target.source}」の stage geometry は利用できません。`);
        return;
      }
      inputByRuntimeId.set(target.runtimeOwnerId, structuredClone(input));
    }

    const targetIds = new Set(targets.map((target) => target.runtimeOwnerId));
    const originalGeometry = new Map<ElementId, ComputedGeometry | undefined>(
      [...targetIds].map((id) => [id, computedGeometry.get(id)])
    );
    for (const [id, input] of inputByRuntimeId) computedGeometry.set(id, input);
    const materializeTransformationValue = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(materializeTransformationValue);
      if (!value || typeof value !== "object") return value;
      const candidate = value as Record<string, unknown>;
      if (candidate.kind === "expression") {
        const evaluated = evaluateNumericValue({
          value: candidate as NumericValue,
          computedGeometry,
          baseTransformationGeometry,
          transformationStageGeometry,
          elementsById: runtimeElementsById,
          elements: runtimeElements
        });
        return evaluated.value ?? value;
      }
      if (candidate.mode === "derived" && typeof candidate.elementId === "string" && typeof candidate.pointKey === "string") {
        const point = resolveDerivedPoint(
          selectedTransformationGeometry(candidate.elementId, candidate.stagePath as readonly string[] | undefined),
          candidate.pointKey,
          runtimeElementsById
        );
        return point ? { mode: "coordinate", x: point.x, y: point.y } : value;
      }
      if (candidate.mode === "reference" && typeof candidate.pointId === "string") {
        const point = selectedTransformationGeometry(candidate.pointId, candidate.stagePath as readonly string[] | undefined);
        return point?.kind === "point" ? { mode: "coordinate", x: point.x, y: point.y } : value;
      }
      return Object.fromEntries(Object.entries(candidate).map(([key, child]) => [key, materializeTransformationValue(child)]));
    };
    const rawSynthetic = transformationSyntheticElement(recipe, targets, scope);
    const scalarSourceOrder = recipe.runtimeSourceOrder ?? recipe.sourceStatementIndex;
    const recipeEntries = transformationNumericBindingsByRecipeId.get(recipe.id);
    const admitsInspection = selected && firstSelectedAttempt && recipe.enabled && recipe.construction === selected.construction &&
      recipe.operation.kind === selected.construction && recipe.sourceStatementId === selected.sourceStatementId &&
      recipe.sourceStatementIndex === selected.sourceStatementIndex && scalarSourceOrder === selected.sourceOrder &&
      recipe.stageName === selected.stageName && recipe.recipeOwnerPath.length === 0 && recipe.runtimeInstancePath === undefined &&
      targets.length === selected.targets.length && recipe.targets.length === selected.targets.length &&
      !options.moduleMaterialization && selected.targets.every(({ ownerId, endpointKey }, index) => {
        const actual = targets[index];
        const source = recipe.targets[index];
        const authored = elementsById.get(ownerId);
        const runtime = runtimeElementsById.get(ownerId);
        return !!actual && !!source && actual.ownerId === ownerId && actual.runtimeOwnerId === ownerId && source.ownerId === ownerId &&
          actual.endpointKey === endpointKey && source.endpointKey === endpointKey &&
          actual.stagePath.length === 0 && source.stagePath.length === 0 &&
          actual.occurrenceIndex === undefined && source.occurrenceIndex === undefined && !generatedOwnerIds.has(ownerId) &&
          !!authored && !!runtime && isLineLikeElement(authored) && isLineLikeElement(runtime);
      });
    const selectedEntry = admitsInspection && recipeEntries && recipeEntries.length <= (selected.construction === "edge" ? 1 : 6)
      ? recipeEntries.filter(entry => entry.parameterPath === selected.parameterPath || entry.parameterKey === selected.parameterKey)
      : undefined;
    const typedEntry = selectedEntry?.length === 1 && selectedEntry[0]?.typedExpression &&
      selectedEntry[0].parameterPath === selected?.parameterPath && selectedEntry[0].parameterKey === selected.parameterKey
      ? selectedEntry[0] : undefined;
    let observed: { frame: ScalarInspectionFrame; value: ScalarEvaluation } | undefined;
    const numericMaterialization = materializeNumericBindingElement(
      rawSynthetic,
      recipeEntries,
      actualReads ? id => {
        actualReads.read(`binding:${id}`);
        return bindingLookup(id);
      } : bindingLookup,
      (reference) => resolveGeometryPropertyForEvaluation(reference, scalarSourceOrder),
      (target) => resolveGeometryTargetForEvaluation(
        target,
        scalarSourceOrder,
        bindingLookup
      ),
      scalarBindingResolver?.resolveOptionalMember
        ? (target, type) => scalarBindingResolver.resolveOptionalMember!(target, type, scalarSourceOrder)
        : undefined,
      runtimeElements,
      collectionLookupsForEvaluation(scalarSourceOrder),
      undefined,
      geometryRuntime.serviceGeometryDemand,
      typedEntry && inspection ? {
        frame: (entry, node) => entry === typedEntry
          ? inspection.frame({ recipeId: recipe.id, parameterKey: entry.parameterKey }, node) : undefined,
        applied: (frame, value) => { observed = { frame, value }; }
      } : undefined
    );
    if (!numericMaterialization.ok) {
      errors.push(...numericMaterialization.errors);
      for (const target of targets) {
        const id = target.runtimeOwnerId;
        const original = originalGeometry.get(id);
        if (target.stagePath.length === 0 || (target.stagePath.length === 1 && target.stagePath[0] === "final")) {
          computedGeometry.delete(id);
          failedElementIds.add(id);
        } else if (original) {
          computedGeometry.set(id, original);
        } else {
          computedGeometry.delete(id);
        }
      }
      return;
    }
    const synthetic = materializeTransformationValue(numericMaterialization.element) as CadElement;
    runtimeElementsById.set(synthetic.id, synthetic);
    const errorCountBefore = errors.length;
    let kernelCommits = 0;
    if (recipe.enabled) {
      evaluateElement(synthetic, {
        ...(observed ? { observeTransformationCommit: (committed: CadElement) => {
          kernelCommits = committed === synthetic ? kernelCommits + 1 : 2;
        } } : {}),
        computedGeometry,
        resolveGeometrySnapshot: selectedTransformationGeometry,
        computedGeometryValues,
        elementsById: runtimeElementsById,
        errors,
        warnings,
        disabledByGroupId,
        localVariables: { localVariableValues: new Map(), localVariableNames: new Map() },
        elements: runtimeElements
      });
    }
    runtimeElementsById.delete(synthetic.id);
    if (errors.length !== errorCountBefore) {
      for (const target of targets) {
        const id = target.runtimeOwnerId;
        const original = originalGeometry.get(id);
        if (recipe.construction === "move" && target.stagePath.length === 0) {
          computedGeometry.delete(id);
          failedElementIds.add(id);
        } else if (original) {
          computedGeometry.set(id, original);
        } else {
          computedGeometry.delete(id);
        }
      }
      return;
    }

    const checkpoints: { key: string; geometry: ComputedGeometry }[] | undefined =
      kernelCommits === 1 && observed && selected ? [] : undefined;
    let terminalTargets = 0;
    for (const target of targets) {
      const output = computedGeometry.get(target.runtimeOwnerId);
      if (!output) continue;
      publishTransformationTarget(recipe, recipeIndex, target, output, checkpoints
        ? (key, geometry) => { checkpoints.push({ key, geometry }); }
        : undefined);
      if (recipe.stageName && checkpoints && isLineLikeGeometry(output)) terminalTargets++;
    }
    if (checkpoints && observed && selected && terminalTargets === selected.targets.length) {
      inspection?.accept(observed.frame, true);
      committedTransformationInspection = { value: observed.value, targets: selected.targets, checkpoints };
    }
    for (const target of targets) {
      if (target.stagePath.length > 0) {
        const original = originalGeometry.get(target.runtimeOwnerId);
        if (original) computedGeometry.set(target.runtimeOwnerId, original);
        else computedGeometry.delete(target.runtimeOwnerId);
      }
    }
  };

  const executeTransformationRecipe = (recipe: TransformationRecipe, recipeIndex: number, controllers: readonly ElementId[],
    scope?: ReadonlyMap<ElementId, ElementId>, bindingLookup?: (bindingId: BindingId) => ScalarEvaluation, skipped = false) => {
    const completed = completedTransformationTargets.get(recipeIndex) ?? new Set<ElementId>();
    const expandedTargets = recipe.targets.map((target) => runtimeTargetsFor(recipe, target, scope)
      .filter(target => !completed.has(target.runtimeOwnerId)));
    if (expandedTargets.some((targets) => targets.length === 0)) return;
    const apply = (targets: readonly RuntimeRecipeTarget[]) => {
      if (!skipped) {
        executeTransformationInvocation(recipe, recipeIndex, targets, bindingLookup, scope);
      } else {
        for (const target of targets) {
          const input = transformationTargetInput(target);
          if (input) publishTransformationTarget(recipe, recipeIndex, target, input);
        }
      }
      for (const target of targets) completed.add(target.runtimeOwnerId);
      completedTransformationTargets.set(recipeIndex, completed);
    };
    const invoke = (targets: readonly RuntimeRecipeTarget[]) => {
      if (!actualReads) return apply(targets);
      // A template can run once per row. Couple only the targets of this
      // invocation, retaining the previous publication even for no-op kernels.
      const invocation = `local:${actualReads.frame()}`;
      actualReads.within(invocation, () => {
        for (const controller of controllers) actualReads.read(`element:${controller}`);
        if (!skipped) actualReads.read(`transformation-recipe:recipe:${recipe.id}`);
        for (const target of targets) {
          actualReads.read(`element:${target.runtimeOwnerId}`);
          const prior = lastPublication.get(target.runtimeOwnerId);
          if (prior) actualReads.read(prior);
        }
        apply(targets);
      });
    };
    // Skipped targets publish their own unchanged prefix independently.
    if ((skipped && actualReads) || recipe.operation.kind === "reverse") {
      for (const targets of expandedTargets) {
        for (const target of targets) invoke([target]);
      }
      return;
    }
    if (recipe.construction === "edge" && expandedTargets.some((targets) => targets.length > 1)) {
      const count = Math.max(...expandedTargets.map((targets) => targets.length));
      for (let index = 0; index < count; index += 1) {
        const pair = expandedTargets.map((targets) => targets[index] ?? (targets.length === 1 ? targets[0] : undefined));
        if (pair.some((target) => target === undefined)) {
          recipeError(recipe, recipe.targets[0]!, "coupled generated occurrences が対応付けできません。");
          continue;
        }
        invoke(pair as RuntimeRecipeTarget[]);
      }
      return;
    }
    invoke(expandedTargets.flat());
  };

  const transformationDependencyRuntimeIds = (dependency: { ownerId: ElementId; occurrenceIndex?: string }): ElementId[] => {
    const rows = forGroupGeneratedRows.filter((row) => row.templateElementId === dependency.ownerId);
    if (dependency.occurrenceIndex !== undefined) {
      const index = Number(dependency.occurrenceIndex);
      return Number.isInteger(index) && index >= 0 && rows[index] ? [rows[index]!.generatedElementId] : [];
    }
    if (generatedOwnerIds.has(dependency.ownerId)) return rows.map((row) => row.generatedElementId);
    return [dependency.ownerId];
  };
  const generatedOwnerGroupsResolved = (templateElementId: ElementId): boolean => {
    const template = elementsById.get(templateElementId);
    if (!template) return false;
    let parentGroupId = template.parentGroupId;
    const visited = new Set<ElementId>();
    let outermostGroupId: ElementId | undefined;
    while (parentGroupId && !visited.has(parentGroupId)) {
      visited.add(parentGroupId);
      const parent = elementsById.get(parentGroupId);
      if (!parent) return false;
      if (isForGroupElement(parent)) {
        outermostGroupId = parent.id;
      }
      parentGroupId = parent.parentGroupId;
    }
    if (!outermostGroupId) return false;
    // Expected occurrence counts for nested groups describe their generated
    // descendants, not the number of generated instances of the group itself.
    // Wait for the outermost authored group when it has a stable runtime ID;
    // generated roots are evaluated atomically at the enclosing scheduler
    // boundary, after their generated rows have been materialized.
    return generatedOwnerIds.has(outermostGroupId) ||
      (completedElementIds.has(outermostGroupId) && !failedElementIds.has(outermostGroupId));
  };
  const transformationDependencyAvailable = (dependency: { ownerId: ElementId; stagePath: readonly string[]; occurrenceIndex?: string }, scope?: ReadonlyMap<ElementId, ElementId>): boolean => {
    const currentId = scope?.get(dependency.ownerId);
    if (currentId && dependency.occurrenceIndex === undefined) {
      if (dependency.stagePath.length === 0 || (dependency.stagePath.length === 1 && dependency.stagePath[0] === "final")) return computedGeometry.has(currentId);
      if (dependency.stagePath.length === 1 && dependency.stagePath[0] === "base") return baseTransformationGeometry.has(currentId);
      return transformationStageGeometry.has(transformationStageKey(currentId, undefined, dependency.stagePath));
    }
    if (generatedOwnerIds.has(dependency.ownerId)) {
      const rows = forGroupGeneratedRows.filter((row) => row.templateElementId === dependency.ownerId);
      const expectedCount = forGroupExpectedOccurrenceCountByTemplateId.get(dependency.ownerId);
      if (expectedCount === undefined) return false;
      if (dependency.occurrenceIndex !== undefined) {
        const runtimeIds = transformationDependencyRuntimeIds(dependency);
        if (runtimeIds.length === 0) return generatedOwnerGroupsResolved(dependency.ownerId);
        return runtimeIds.every((runtimeId) => {
          if (dependency.stagePath.length === 0 ||
            (dependency.stagePath.length === 1 && dependency.stagePath[0] === "final")) {
            return computedGeometry.has(runtimeId);
          }
          if (dependency.stagePath.length === 1 && dependency.stagePath[0] === "base") {
            return baseTransformationGeometry.has(runtimeId);
          }
          return transformationStageGeometry.has(
            transformationStageKey(runtimeId, undefined, dependency.stagePath)
          );
        });
      }
      if (rows.length !== expectedCount) return false;
      if (expectedCount === 0) return generatedOwnerGroupsResolved(dependency.ownerId);
      if (rows.some((row) =>
        !completedElementIds.has(row.generatedElementId) || failedElementIds.has(row.generatedElementId)
      )) return false;
    }
    const runtimeIds = transformationDependencyRuntimeIds(dependency);
    if (runtimeIds.length === 0) return false;
    return runtimeIds.every((runtimeId) => {
      if (dependency.stagePath.length === 0 ||
        (dependency.stagePath.length === 1 && dependency.stagePath[0] === "final")) {
        return computedGeometry.has(runtimeId);
      }
      if (dependency.stagePath.length === 1 && dependency.stagePath[0] === "base") {
        return baseTransformationGeometry.has(runtimeId);
      }
      return transformationStageGeometry.has(
        transformationStageKey(runtimeId, undefined, dependency.stagePath)
      );
    });
  };
  const transformationRecipeReady = (recipeIndex: number, recipe: TransformationRecipe, scope?: ReadonlyMap<ElementId, ElementId>, bindingLookup?: (bindingId: BindingId) => ScalarEvaluation, skipped = false): boolean => {
    const plan = transformationPlanByRecipeIndex.get(recipeIndex);
    if (plan) {
      if (plan.predecessorRecipeIndices.some((priorIndex) => !completedTransformationRecipeIndices.has(priorIndex) &&
        (!scope || recipeList[priorIndex]!.targets.some(target => {
          const runtimeId = scope.get(target.ownerId);
          return !runtimeId || !completedTransformationTargets.get(priorIndex)?.has(runtimeId);
        })))) return false;
      if (plan.prerequisites.some((dependency) => !transformationDependencyAvailable(dependency, scope))) return false;
      if (!skipped && plan.argumentDependencies.some(dependency => {
        if (transformationDependencyAvailable(dependency, scope)) return false;
        const id = scope?.get(dependency.ownerId) ?? dependency.ownerId;
        // A completed drawable with no base has a terminal dependency error.
        // Let Move's normal evaluator report it instead of waiting indefinitely.
        return recipe.construction !== "move" || !completedElementIds.has(id) || baseTransformationGeometry.has(id);
      })) return false;
      for (const occurrence of skipped ? [] : plan.geometryValuePrerequisites ?? []) {
        const key = geometryValueOccurrenceKey(occurrence);
        const entry = lazyFrameGeometryValues.get(key);
        if (entry && bindingLookup) {
          const dependencies = (options.typedDependencyGraph ?? dependencyGraph)?.edges.filter(edge => edge.from.kind === "geometry-value" && edge.from.id === key && graphEdgeIsActive(edge)) ?? [];
          if (dependencies.some(edge => edge.to.kind === "geometry-stage"
            ? !transformationDependencyAvailable({ ownerId: edge.to.ownerId, stagePath: edge.to.stagePath }, scope)
            : edge.to.kind === "binding" ? bindingLookup(edge.to.id).status !== "ok" : !endpointIsReady(typedDependencyEndpointId(edge.to)))) return false;
          const previous = activeGeometryValueBindingLookup;
          activeGeometryValueBindingLookup = bindingLookup;
          computedGeometryValues.delete(key);
          try { evaluateGeometryValueEntry(entry, recipe.runtimeSourceOrder ?? recipe.sourceStatementIndex, true); }
          finally { activeGeometryValueBindingLookup = previous; }
        }
        if (!computedGeometryValues.has(key)) return false;
      }
      if (!skipped && plan.scalarPrerequisites.some((bindingId) => {
        if (!bindingLookup && endpointIsReady(`binding:${bindingId}`)) return false;
        const value = (bindingLookup ?? scalarBindingResolver?.resolveBinding)?.(bindingId);
        return !value || (value.status === "error" && value.issueCode === "evaluation-binding-unavailable");
      })) return false;
    }
    for (const target of recipe.targets) {
      if (!transformationDependencyAvailable(target, scope)) return false;
    }
    return true;
  };
  const evaluateReadyTransformationRecipes = (scope?: ReadonlyMap<ElementId, ElementId>, bindingLookup?: (bindingId: BindingId) => ScalarEvaluation) => {
    let progressed = true;
    while (progressed) {
      progressed = false;
      for (const [recipeIndex, recipe] of recipeList.entries()) {
        if (!pendingTransformationRecipes.has(recipeIndex)||(moduleDemand&&!moduleDemand.allowsRecipe(recipe))) continue;
        // An indexed selector is a no-op in every other generated frame.
        // Publish that frame's unchanged prefix with its actual runtime owner.
        if (scope && recipe.targets.every(target => scope.has(target.ownerId)) &&
          recipe.targets.every(target => completedTransformationTargets.get(recipeIndex)?.has(scope.get(target.ownerId)!))) continue;
        if (scope && recipe.stageName && recipe.targets.every(target => scope.has(target.ownerId)) &&
          recipe.targets.some(target => runtimeTargetsFor(recipe, target, scope).length === 0)) {
          const plan = transformationPlanByRecipeIndex.get(recipeIndex);
          const predecessorsReady = (plan?.predecessorRecipeIndices ?? []).every(prior =>
            recipeList[prior]!.targets.every(target => !scope.has(target.ownerId) ||
              completedTransformationTargets.get(prior)?.has(scope.get(target.ownerId)!)));
          if (predecessorsReady && recipe.targets.every(target => computedGeometry.has(scope.get(target.ownerId)!))) {
            const completed = completedTransformationTargets.get(recipeIndex) ?? new Set<ElementId>();
            for (const target of recipe.targets) {
              const runtimeId = scope.get(target.ownerId)!;
              const prior = lastPublication.get(runtimeId);
              if (prior) actualReads?.within(ActualReads.stageEndpoint(runtimeId, [recipe.stageName]), () => actualReads.read(prior));
              transformationStageGeometry.set(transformationStageKey(runtimeId, undefined, [recipe.stageName]), structuredClone(computedGeometry.get(runtimeId)!));
              completed.add(runtimeId);
            }
            completedTransformationTargets.set(recipeIndex, completed);
          }
          continue;
        }
        if (scope && (recipe.targets.some(target => !scope.has(target.ownerId)) ||
          recipe.targets.some(target => runtimeTargetsFor(recipe, target, scope).length === 0) ||
          recipe.targets.every(target => completedTransformationTargets.get(recipeIndex)?.has(scope.get(target.ownerId)!)))) continue;
        const controllers: ElementId[] = [];
        let skipped = false;
        let waiting = false;
        for (const guard of recipe.runtimeConditionalGuards ?? []) {
          const id = scope?.get(guard.controllerId) ?? guard.controllerId;
          if (actualReads) controllers.push(id);
          const branch = conditionalGroupStates.get(id);
          if (branch === undefined || branch === null) {
            waiting = true;
            break;
          }
          if (branch !== guard.branch) {
            skipped = true;
            break;
          }
        }
        if (waiting) {
          // Controllers within loops exist only inside their generated frame.
          // Retire the aggregate recipe only after every generated target has
          // its receipt; the global scheduler must never replay a frame.
          const completed = completedTransformationTargets.get(recipeIndex);
          if (!scope && recipe.targets.every(target => {
            if (target.occurrenceIndex !== undefined || !generatedOwnerIds.has(target.ownerId) ||
                !generatedOwnerGroupsResolved(target.ownerId)) return false;
            const rows = forGroupGeneratedRows.filter(row => row.templateElementId === target.ownerId);
            const expected = forGroupExpectedOccurrenceCountByTemplateId.get(target.ownerId);
            if (expected === undefined || rows.length !== expected) return false;
            return rows.every(row => completed?.has(row.generatedElementId));
          })) {
            pendingTransformationRecipes.delete(recipeIndex);
            completedTransformationRecipeIndices.add(recipeIndex);
            progressed = true;
          }
          continue;
        }
        const plan = transformationPlanByRecipeIndex.get(recipeIndex);
        const rank = typedDependencyEndpointRankById.get(`transformation-recipe:recipe:${recipe.id}`);
        if (!skipped && linearMutationResolver && plan?.scalarPrerequisites.length && rank !== undefined) {
          // Release the recipe's immutable scalar prerequisites by graph rank
          // without moving the authored cursor or retiring control scopes.
          linearMutationResolver.advanceTo({
            kind: "beforeStatement",
            sourceOrder: Number.NEGATIVE_INFINITY,
            dependencyExecutionPosition: rank
          }, dependencyReadyVersionIdsForSourceOrder(Number.NEGATIVE_INFINITY), dependencyScheduledPrerequisiteVersionIdsByVersionId);
        }
        if (!transformationRecipeReady(recipeIndex, recipe, scope, bindingLookup, skipped)) continue;
        executeTransformationRecipe(recipe, recipeIndex, controllers, scope, bindingLookup, skipped);
        if (!scope) {
          pendingTransformationRecipes.delete(recipeIndex);
          completedTransformationRecipeIndices.add(recipeIndex);
        }
        if (!scope && recipe.runtimeInstancePath?.length) captureReadyModuleInstanceBases();
        progressed = true;
      }
    }
  };

  // Dynamic conditional controllers are activated only at this existing
  // scheduler boundary. The graph supplies both the controller's enclosing
  // guard path and the required endpoint prerequisites; no source is parsed
  // and no second scalar evaluator is introduced here.
  const reportedConditionalCycles = new Set<string>();
  const graphEndpointById = new Map<string, NonNullable<TypedDependencyGraph>["edges"][number]["from"]>();
  const geometryValueIndexByEndpointId = new Map<string, number>();
  for (const [index, entry] of geometryValueProgram.entries()) {
    geometryValueIndexByEndpointId.set(`geometry-value:${geometryValueOccurrenceKey(entry.occurrence)}`, index);
  }
  for (const edge of options.typedDependencyGraph?.edges ?? []) {
    graphEndpointById.set(typedDependencyEndpointId(edge.from), edge.from);
    graphEndpointById.set(typedDependencyEndpointId(edge.to), edge.to);
  }
  // The ordinary frontier and the controller activation path share one
  // dependency projection. Actual branch selection changes the topology;
  // sparse demand changes only the admitted binding prerequisites.
  const projectActiveDependencyFrontier = () => {
    if (!options.typedDependencyGraph) return undefined;
    activeDependencyProjection = resolveTypedDependencyGraphRuntime(options.typedDependencyGraph, conditionalBranchSelections);
    geometryValueEndpointRankById = new Map(activeDependencyProjection.dependencyOrder.map((id,index) => [id,index] as const));
    setTypedDependencyEndpointRanks(activeDependencyProjection.dependencyOrder);
    dependencyScheduleDirty = false;
    return activeDependencyProjection;
  };
  projectActiveDependencyFrontier();
  const refreshDemandBindingSchedule = () => {
    if (!dependencyScheduleDirty) return;
    setTypedDependencyEndpointRanks(activeDependencyProjection?.dependencyOrder ?? []);
    dependencyScheduleDirty = false;
  };
  endpointIsReady = (endpointId: string, visiting = new Set<string>()): boolean => {
    const endpoint = graphEndpointById.get(endpointId);
    if (!endpoint || visiting.has(endpointId)) return false;
    const nextVisiting = new Set(visiting).add(endpointId);
    if (endpoint.kind === "geometry-stage") {
      return transformationDependencyAvailable(endpoint);
    }
    if (endpoint.kind === "geometry-value") {
      return evaluatedGeometryValueEntries.has(geometryValueIndexByEndpointId.get(endpointId) ?? -1);
    }
    if (endpoint.kind === "element") {
      return completedElementIds.has(endpoint.id) &&
        (runtimeElementsById.get(endpoint.id)?.type === "forGroup" || computedGeometry.has(endpoint.id));
    }
    if (endpoint.kind === "transformation-recipe") {
      const recipeIndex = recipeList.findIndex((recipe) => `recipe:${recipe.id}` === endpoint.id);
      return recipeIndex >= 0 && completedTransformationRecipeIndices.has(recipeIndex);
    }
    if (endpoint.kind === "module-occurrence") {
      const instanceId = endpoint.id.replace(/^module-occurrence:/, "");
      return completedModuleInstanceIds.has(instanceId) &&
        !failedModuleInstanceIds.has(instanceId) && instanceBaseGeometry.has(instanceId);
    }
    if (endpoint.kind === "style-property") {
      const links = options.typedDependencyGraph?.directByEndpointId.get(endpointId) ?? [];
      return links.filter(graphEdgeIsActive).every(edge => endpointIsReady(typedDependencyEndpointId(edge.to), nextVisiting));
    }
    if (endpoint.kind === "missing") return false;
    if (endpoint.kind === "version") return false;
    if (!scalarBindingResolver) return false;
    const prerequisites = options.typedDependencyGraph?.edges.filter((edge) =>
      typedDependencyEndpointId(edge.from) === endpointId && graphEdgeIsActive(edge)
    ) ?? [];
    if (prerequisites.some((edge) => !endpointIsReady(typedDependencyEndpointId(edge.to), nextVisiting))) return false;
    return scalarBindingResolver.resolveBinding(endpoint.id).status === "ok";
  };
  scheduledPrerequisitesReadyForVersion = (versionId: string, readyVersionIds = new Set<string>()): boolean => {
    const bindingId = options.bindingVersions?.versionsById.get(versionId)?.bindingId;
    if (bindingId && pendingGeometryControllerBindingIds.has(bindingId)) return false;
    const prerequisiteEndpointIds = dependencyPrerequisiteEndpointIdsByVersionId.get(versionId) ?? [];
    return prerequisiteEndpointIds.every((endpointId) => {
      if (endpointIsReady(endpointId)) return true;
      const endpoint = graphEndpointById.get(endpointId);
      if (endpoint?.kind !== "binding") return false;
      const dependentVersion = options.bindingVersions?.versionsById.get(versionId);
      const dependentRank = bindingVersionDependencyExecutionPositionById.get(versionId);
      const targetVersionId = options.bindingVersions?.versionIdsByBindingId.get(endpoint.id)?.at(-1);
      const targetVersion = targetVersionId
        ? options.bindingVersions?.versionsById.get(targetVersionId)
        : undefined;
      const targetRank = targetVersionId
        ? bindingVersionDependencyExecutionPositionById.get(targetVersionId)
        : undefined;
      if (targetVersion !== undefined && dependentVersion !== undefined &&
        targetVersion.sourceOrder < dependentVersion.sourceOrder && targetRank === undefined) return true;
      return targetVersionId !== undefined && readyVersionIds.has(targetVersionId) &&
        targetRank !== undefined && dependentRank !== undefined && targetRank < dependentRank;
    });
  };
  dependencyReadyVersionIdsForSourceOrder = (sourceOrder: number) => {
    const candidateVersions = (options.bindingVersions?.versions ?? []).filter((version) =>
      (version.sourceOrder < sourceOrder || earlyNumericDependencyVersionIds.has(version.id)) && bindingVersionDependencyExecutionPositionById.has(version.id)
    );
    const readyVersionIds = new Set<string>();
    let progressed = true;
    while (progressed) {
      progressed = false;
      for (const version of candidateVersions) {
        if (readyVersionIds.has(version.id) ||
          !scheduledPrerequisitesReadyForVersion(version.id, readyVersionIds)) continue;
        readyVersionIds.add(version.id);
        progressed = true;
      }
    }
    return readyVersionIds;
  };
  dependencyExecutionPositionForSourceOrder = (sourceOrder, currentPosition) => {
    const scheduledPositions = (options.bindingVersions?.versions ?? [])
      .filter((version) => version.sourceOrder < sourceOrder)
      .flatMap((version) => {
        const position = bindingVersionDependencyExecutionPositionById.get(version.id);
        return position === undefined ? [] : [position];
      });
    return [...scheduledPositions, ...(currentPosition === undefined ? [] : [currentPosition])]
      .reduce<number | undefined>((maximum, position) => maximum === undefined ? position : Math.max(maximum, position), undefined);
  };
  const unavailableModulePrerequisiteForElement = (elementId: ElementId): { failed: boolean; excluded: boolean } | undefined => {
    const prerequisiteIds = (options.typedDependencyGraph?.directByEndpointId.get(`element:${elementId}`) ?? [])
      .filter((edge) => edge.to.kind === "module-occurrence" && graphEdgeIsActive(edge))
      .map((edge) => edge.to.id.replace(/^module-occurrence:/, ""));
    for (const instanceId of prerequisiteIds) {
      if (failedModuleInstanceIds.has(instanceId)) return { failed: true, excluded: false };
      if (!moduleInstanceIdsWithinEvaluationLimit.has(instanceId)) return { failed: false, excluded: true };
    }
    return undefined;
  };
  const hasFailedGeometryPrerequisite = (elementId: ElementId): boolean => {
    if (options.typedDependencyGraph) {
      return options.typedDependencyGraph.edges.some((edge) => {
        if (
          edge.from.kind !== "element" ||
          edge.from.id !== elementId ||
          !graphEdgeIsActive(edge)
        ) return false;
        if (edge.to.kind === "module-occurrence") {
          return failedModuleInstanceIds.has(edge.to.id.replace(/^module-occurrence:/, ""));
        }
        if (edge.to.kind !== "element" && edge.to.kind !== "geometry-stage") return false;
        const prerequisiteId = edge.to.kind === "geometry-stage" ? edge.to.ownerId : edge.to.id;
        if (prerequisiteId === elementId) return false;
        const runtimeDependencyId = activeForGroupElementIdMap.get(prerequisiteId) ?? prerequisiteId;
        return errors.some((error) => error.elementId === runtimeDependencyId || error.elementId === prerequisiteId);
      });
    }
    const graph = dependencyGraph;
    return (graph?.edges ?? []).some((edge) => {
      if (
        edge.kind !== "geometry" ||
        edge.from.kind !== "element" ||
        edge.from.id !== elementId ||
        edge.to.kind !== "element" ||
        !graphEdgeIsActive(edge)
      ) return false;
      const runtimeDependencyId = activeForGroupElementIdMap.get(edge.to.id) ?? edge.to.id;
      return errors.some((error) => error.elementId === runtimeDependencyId || error.elementId === edge.to.id);
    });
  };
  geometryValuePrerequisitesReady = (endpointId) => {
    const visitGeometryPrerequisites = (dependencyId: string, visiting: ReadonlySet<string>): boolean => {
      if (visiting.has(dependencyId)) return false;
      const endpoint = graphEndpointById.get(dependencyId);
      if (!endpoint) return false;
      if (
        endpoint.kind === "element" || endpoint.kind === "geometry-stage" ||
        endpoint.kind === "module-occurrence" || endpoint.kind === "transformation-recipe"
      ) return endpointIsReady(dependencyId);
      if (endpoint.kind === "geometry-value") return endpointIsReady(dependencyId);
      if (endpoint.kind !== "binding") return true;
      const nextVisiting = new Set(visiting).add(dependencyId);
      return (options.typedDependencyGraph?.edges ?? []).filter((edge) =>
        typedDependencyEndpointId(edge.from) === dependencyId && graphEdgeIsActive(edge)
      ).every((edge) => visitGeometryPrerequisites(typedDependencyEndpointId(edge.to), nextVisiting));
    };
    return (options.typedDependencyGraph?.edges ?? []).filter((edge) =>
      typedDependencyEndpointId(edge.from) === endpointId && graphEdgeIsActive(edge)
    ).every((edge) => visitGeometryPrerequisites(typedDependencyEndpointId(edge.to), new Set([endpointId])));
  };
  // Guard edges are immutable for this evaluation. Ordinary drawings without
  // conditional controllers must not rescan the entire dependency graph for
  // every drawable just because geometry-only controllers are supported.
  const hasConditionalControllers = options.typedDependencyGraph?.edges.some(edge =>
    edge.activation?.guards.some(guard => guard.controllerExpression || guard.controllerKind === "geometry-value-coalesce")
  ) ?? false;
  const activateReadyConditionalControllers = (sourceExecutionPositionLimit: number, pendingElement: CadElement) => {
    if (!options.typedDependencyGraph ||
        (!hasConditionalControllers && !(moduleDemand?.pendingIndices().length))) {
      return { changed: false, nonStyleActivated: false };
    }
    // A geometry-only document still owns typed conditional selectors.
    // Do not require an unrelated scalar declaration to release a branch.
    const controllerBindingLookup = scalarBindingResolver?.resolveBinding ?? unavailableScalarBinding;
    let changed = false;
    let nonStyleActivated = false;
    let progressed = true;
    let preparedPendingElement = false;
    while (progressed) {
      progressed = false;
      // Resolve a compiler-owned selected index at the existing controller
      // boundary, then refresh demand before considering inner guards.
      for(const selector of moduleDemand?.pendingIndices()??[]){
        const entryIndex=geometryValueIndexByEndpointId.get(selector.sourceEndpointId);
        const entry=entryIndex===undefined?undefined:geometryValueProgram[entryIndex];
        const bindingId=selector.sourceEndpointId.startsWith("binding:")?selector.sourceEndpointId.slice("binding:".length):undefined;
        const versionId=bindingId?options.bindingVersions?.versionIdsByBindingId.get(bindingId)?.at(-1):undefined;
        const version=versionId?options.bindingVersions?.versionsById.get(versionId):undefined;
        const owner=selector.sourceEndpointId.startsWith("element:")?selector.sourceEndpointId.slice("element:".length):undefined;
        const position=entry?.sourceExecutionPosition??entry?.executionPosition??version?.sourceOrder??
          (owner?options.scalarExecutionPositionByElementId?.get(owner)??options.statementInfoByElementId?.get(owner)?.statementIndex:undefined);
        if(position!==undefined&&(!linearMutationOrderingActive||position<=sourceExecutionPositionLimit)){
          linearMutationResolver?.advanceTo({kind:"beforeStatement",sourceOrder:position,
            dependencyExecutionPosition:dependencyExecutionPositionForSourceOrder(position,typedDependencyEndpointRankById.get(selector.sourceEndpointId))},
            dependencyReadyVersionIdsForSourceOrder(position),dependencyScheduledPrerequisiteVersionIdsByVersionId);
        }
        const evaluation=evaluateOccurrenceIndexForEvaluation(selector.expression,position??sourceExecutionPositionLimit,controllerBindingLookup);
        if(evaluation.status!=="ok"||evaluation.value.kind!=="number"||!moduleDemand?.recordIndex(selector,evaluation.value.value))continue;
        refreshModuleDemand();changed=true;nonStyleActivated=true;progressed=true;
      }
      for (const candidate of hasConditionalControllers ? typedDependencyControllerCandidates(
        options.typedDependencyGraph,
        conditionalBranchSelections,
        edge=>!moduleDemand||moduleDemand.allowsEdge(edge)
      ) : []) {
        if (conditionalBranchSelections.has(candidate.controllerId)||
          (moduleDemand&&!moduleDemand.allowsController(candidate.controllerId,candidate.sourceEndpointId))) continue;
        // Element-owned selectors have neither a geometry-value entry nor a
        // binding-version clock. Only the current ordinary consumer supplies
        // the missing source/rank fence, before the readiness check. This
        // cannot advance a different pending owner or a generated frame.
        if (!preparedPendingElement && pendingElements[0] === pendingElement &&
            candidate.sourceEndpointId === `element:${pendingElement.id}` &&
            !isContainerElement(pendingElement) && !inactiveConditionalGroupId(pendingElement)) {
          refreshDemandBindingSchedule();
          advanceLinearBindingsBefore(pendingElement);
          preparedPendingElement = true;
        }
        const entryIndex = geometryValueIndexByEndpointId.get(candidate.sourceEndpointId);
        const entry = entryIndex === undefined ? undefined : geometryValueProgram[entryIndex];
        const entrySourcePosition = entry?.sourceExecutionPosition ?? entry?.executionPosition;
        // A ready selector cannot release an ordered geometry controller
        // before its source position and reorder earlier carry frames.
        if (linearMutationOrderingActive && entrySourcePosition !== undefined &&
            entrySourcePosition > sourceExecutionPositionLimit) continue;
        const bindingId = candidate.sourceEndpointId.startsWith("binding:")
          ? candidate.sourceEndpointId.slice("binding:".length) : undefined;
        const versionId = bindingId ? options.bindingVersions?.versionIdsByBindingId.get(bindingId)?.at(-1) : undefined;
        const version = versionId ? options.bindingVersions?.versionsById.get(versionId) : undefined;
        const controllerElementId = candidate.sourceEndpointId.startsWith("element:")
          ? candidate.sourceEndpointId.slice("element:".length) : undefined;
        const elementSourcePosition = controllerElementId ? options.scalarExecutionPositionByElementId?.get(controllerElementId)
          ?? options.statementInfoByElementId?.get(controllerElementId)?.statementIndex : undefined;
        // Drawable controllers may own a selected collection without a scalar or
        // geometry-value declaration. Advance their bindings only at the current
        // source frontier, not when examining a future drawable.
        const controllerSourcePosition = entrySourcePosition ?? (version?.control.kind === "linear" ? version.sourceOrder : undefined)
          ?? (elementSourcePosition !== undefined && elementSourcePosition <= sourceExecutionPositionLimit
            ? elementSourcePosition : undefined);
        if (controllerSourcePosition !== undefined &&
          (!linearMutationOrderingActive || controllerSourcePosition <= sourceExecutionPositionLimit)) {
          const dependencyReadyVersionIds = dependencyReadyVersionIdsForSourceOrder(controllerSourcePosition);
          linearMutationResolver?.advanceTo({
            kind: "beforeStatement",
            sourceOrder: controllerSourcePosition,
            dependencyExecutionPosition: dependencyExecutionPositionForSourceOrder(
              controllerSourcePosition,
              typedDependencyEndpointRankById.get(candidate.sourceEndpointId)
            )
          }, dependencyReadyVersionIds, dependencyScheduledPrerequisiteVersionIdsByVersionId);
        }
        if (candidate.prerequisiteEndpointIds.some(id=>!endpointIsReady(id))) continue;
        const ownLocals=lexicalControllerBindings(candidate.lexicalGuards??[]);
        if(!ownLocals)continue;
        let inlineLocals: ReadonlyMap<BindingId,ScalarEvaluation>|undefined;
        if(entry?.inlineCaptureBindingIds!==undefined){
          // Presence is the unique authored consumer edge for an inline
          // operand; the derived property uses a later arm guard.
          const ownerEdges=options.typedDependencyGraph.edges.filter(edge=>edge.kind==="geometry"&&
            typedDependencyEndpointId(edge.to)===candidate.sourceEndpointId&&edge.from.kind!=="module-occurrence");
          const active=ownerEdges.flatMap(edge=>{
            const locals=lexicalControllerBindings(edge.activation?.guards??[]);
            return locals&&entry.inlineCaptureBindingIds!.every(id=>locals.has(id))?[locals]:[];
          });
          if(active.length!==1)continue;
          inlineLocals=active[0];
        }
        let branch:string|undefined;
        let controllerEvaluation:ScalarEvaluation|undefined;
        if(entry){
          const key=geometryValueOccurrenceKey(entry.occurrence);
          const prefix=`${candidate.sourceEndpointId}\u0000${key}\u0000geometry-value:${key}:controller:`;
          if(candidate.controllerId.startsWith(prefix)){
            let path:readonly string[];
            try {
              const parsed:unknown=JSON.parse(candidate.controllerId.slice(prefix.length));
              if(!Array.isArray(parsed)||!parsed.every(part=>typeof part==="string"))continue;
              path=parsed;
            }catch{continue;}
            const sourceOrder=entry.sourceExecutionPosition??entry.executionPosition;
            const previousLookup=activeGeometryValueBindingLookup;
            if(inlineLocals){const fallback=geometryValueBindingLookup();activeGeometryValueBindingLookup=id=>inlineLocals.get(id)??fallback(id);}
            try{branch=withGeometryValueControllerNode(entry.construction,path,sourceOrder,node=>{
              if(node.kind==="coalesce"){
                if(node.left.kind==="reference"&&node.left.target.kind==="geometryValueForBinder"&&!activeGeometryMembersByBinderId.has(node.left.target.binderId))return undefined;
                evaluateGeometryValueEntry({...entry,construction:node.left});
                const selected=!explicitNoneGeometryValues.has(key);
                if(selected&&entryIndex!==undefined)evaluatedGeometryValueEntries.add(entryIndex);
                return selected?"left":"right";
              }
              if(node.kind!=="if"&&node.kind!=="match")return undefined;
              const evaluation=evaluateOccurrenceIndexForEvaluation(node.kind==="if"?node.condition:node.scrutinee,sourceOrder,geometryValueBindingLookup());
              controllerEvaluation=evaluation;
              return evaluation.status==="ok"?typedDependencyScalarControllerBranch(evaluation,candidate.branches):undefined;
            });}finally{activeGeometryValueBindingLookup=previousLookup;}
          }
        }
        if(!branch&&candidate.kind!=="geometry-value-coalesce"&&candidate.expression&&
          !candidate.controllerId.includes(":controller:")){
          const lookupBinding=(id:BindingId)=>ownLocals.get(id)??controllerBindingLookup(id);
          const evaluation=evaluateTypedExpression(candidate.expression,{
            lookupBinding,
            lookupGeometryProperty:reference=>resolveGeometryPropertyForEvaluation(reference,Number.POSITIVE_INFINITY),
            lookupGeometryTarget:target=>resolveGeometryTargetForEvaluation(target,Number.POSITIVE_INFINITY,lookupBinding),
            ...collectionLookupsForEvaluation(Number.POSITIVE_INFINITY)
          });
          controllerEvaluation=evaluation;
          if(evaluation.status==="ok")branch=typedDependencyScalarControllerBranch(evaluation,candidate.branches);
        }
        if (!branch) continue;
        conditionalBranchSelections.set(candidate.controllerId, branch);
        if(controllerEvaluation)controllerEvaluations.set(candidate.controllerId,controllerEvaluation);
        refreshModuleDemand();
        changed = true;
        nonStyleActivated ||= !candidate.sourceEndpointId.startsWith("style-property:");
        progressed = true;
      }
    }
    if (changed) {
      const activeGraph = projectActiveDependencyFrontier();
      for (const cycle of activeGraph?.cycles ?? []) {
        const key = cycle.endpointIds.join("|");
        if (reportedConditionalCycles.has(key)) continue;
        reportedConditionalCycles.add(key);
        const [elementId, missingDependencyId] = cycle.endpointIds;
        const element = elementId ? elementsById.get(elementId.replace(/^element:/, "")) : undefined;
        errors.push({
          code: "dependency-cycle",
          elementId: element?.id ?? elementId ?? "dependency-cycle",
          elementName: element?.name ?? cycle.names[0] ?? "",
          missingDependencyId: missingDependencyId ?? elementId ?? "dependency-cycle",
          missingDependencyName: cycle.names[1],
          message: `依存関係 cycle: ${cycle.names.join(" -> ")}`
        });
      }
    }
    return { changed, nonStyleActivated };
  };
  const reorderPendingElements = (pending: CadElement[]) => {
    if (!activeDependencyProjection) return;
    const activeOrder = activeDependencyProjection.evaluationOrder;
    const rank = new Map(activeOrder.map((id, index) => [id, index] as const));
    const originalOrder = new Map(pending.map((element, index) => [element.id, index] as const));
    pending.sort((left, right) =>
      (rank.get(left.id) ?? Number.MAX_SAFE_INTEGER) - (rank.get(right.id) ?? Number.MAX_SAFE_INTEGER) ||
      (originalOrder.get(left.id) ?? 0) - (originalOrder.get(right.id) ?? 0)
    );
  };

  const discardModuleInstanceGeometry = (snapshot: (typeof instanceSnapshots)[number], runtimeDescendantIds: readonly ElementId[], instancePath: readonly string[]) => {
  instanceBaseGeometry.delete(snapshot.instanceId);
  const descendantIds = new Set([...snapshot.descendantIds, ...runtimeDescendantIds]);
  const isolation = options.extractFailureIsolation;
  const failures = errors.filter(error => descendantIds.has(error.elementId));
  const valueFailures = [...retiredGeometryValueErrors,...geometryValueErrors].filter(error => instancePath.length > 0 && instancePath.every((part, i) => error.occurrence.instancePath[i] === part));
  if (isolation && failedModuleInstanceIds.has(snapshot.instanceId) && moduleInstanceIdsWithinEvaluationLimit.has(snapshot.instanceId) &&
      failures.length + valueFailures.length > 0 &&
      failures.every(error => isolation.elementIds.includes(forGroupGeneratedRows.find(row => row.generatedElementId === error.elementId)?.templateElementId ?? error.elementId)) &&
      valueFailures.every(error => isolation.valueSourceStatementIds.includes(error.occurrence.sourceStatementId))) return;
  for (const id of descendantIds) {
    computedGeometry.delete(id);
    preMutationGeometry.delete(id);
    baseTransformationGeometry.delete(id);
    mirrorCopyPreviews.delete(id);
  }
  for (const key of transformationStageGeometry.keys()) {
    if ([...descendantIds].some((id) => key.startsWith(`${id}\u0000`))) transformationStageGeometry.delete(key);
  }
  for (const [key, entry] of computedGeometryValues) {
    const path = entry.occurrence.instancePath;
    if (path.length >= instancePath.length && instancePath.every((part, index) => path[index] === part)) {
      computedGeometryValues.delete(key);
    }
  }
  for (const [key, occurrence] of explicitNoneGeometryValues) {
    const path = occurrence.instancePath;
    if (path.length >= instancePath.length && instancePath.every((part, index) => path[index] === part)) {
      explicitNoneGeometryValues.delete(key);
    }
  }
  for (let index = geometryMutationExecutions.length - 1; index >= 0; index -= 1) {
    const execution = geometryMutationExecutions[index]!;
    if (descendantIds.has(execution.mutationElementId) || execution.targetElementIds.some((id) => descendantIds.has(id))) {
      geometryMutationExecutions.splice(index, 1);
    }
  }
  };

  const captureReadyModuleInstanceBases = () => actualReads
    ? actualReads.within(undefined, captureModuleBases)
    : captureModuleBases();
  const captureModuleBases = () => {
    for (const snapshot of instanceSnapshots) {
      if (templateDescendantIds.has(snapshot.instanceId) && moduleDemand?.sparseInstanceIds.has(snapshot.instanceId)) continue;
      if (capturedInstanceIds.has(snapshot.instanceId)||(moduleDemand&&!moduleDemand.requestsInstance(snapshot.instanceId))) continue;
      if (!evaluatedElementIds.has(snapshot.instanceId) ||
          !snapshot.descendantIds.every((id) => evaluatedElementIds.has(id)) ||
          snapshot.descendantIds.some((id) => evaluationLimitExcludedElementIds.has(id))) {
        capturedInstanceIds.add(snapshot.instanceId);
        continue;
      }
      const completionIds = snapshot.descendantIds.filter(id=>!moduleDemand||moduleDemand.allowsElement(id)).map((id) => {
        let completionId = id;
        let parentId = elementsById.get(id)?.parentGroupId;
        while (parentId) {
          const parent = elementsById.get(parentId);
          if (!parent) break;
          if (isForGroupElement(parent)) completionId = parent.id;
          parentId = parent.parentGroupId;
        }
        return completionId;
      });
      if (!completionIds.every((id) => completedElementIds.has(id))) continue;
      const runtimeDescendantIds = snapshot.descendantIds.flatMap((id) => templateDescendantIds.has(id)
        ? forGroupGeneratedRows.filter(row => row.templateElementId === id).map(row => row.generatedElementId)
        : [id]);
      const instancePath = snapshot.instancePath ?? options.moduleMaterialization?.runtimeIdentityByElementId.get(snapshot.instanceId)?.path ??
        options.moduleMaterialization?.originByRuntimeElementId.get(snapshot.instanceId)?.instancePath ?? [];
      const pendingBodyMove = instancePath.length > 0 && recipeList.some((recipe, index) =>
        recipe.construction === "move" && recipe.enabled && (!moduleDemand||moduleDemand.allowsRecipe(recipe))&&
        recipe.runtimeInstancePath && instancePath.every((part, i) => recipe.runtimeInstancePath?.[i] === part) &&
        !completedTransformationRecipeIndices.has(index) &&
        recipe.targets.some(target => transformationDependencyRuntimeIds(target).some(id =>
          computedGeometry.has(id) && !completedTransformationTargets.get(index)?.has(id)
        ))
      );
      if (pendingBodyMove) continue;
      const hasUnevaluatedGeometryValue = geometryValueProgram.some((entry, index) =>
        entry.occurrence.instancePath.length >= instancePath.length &&
        instancePath.every((part, pathIndex) => entry.occurrence.instancePath[pathIndex] === part) &&
        !evaluatedGeometryValueEntries.has(index)&&(!moduleDemand||moduleDemand.allowsGeometryValue(entry))
      );
      const hasGeometryValueFailure = instancePath.length > 0 && [...retiredGeometryValueErrors,...geometryValueErrors].some((error) =>
        error.occurrence.instancePath.length >= instancePath.length &&
        instancePath.every((part, index) => error.occurrence.instancePath[index] === part)
      );
      const atomicBindings=moduleDemand?.atomicScalarBindings(snapshot.instanceId)??new Set<string>();
      let pendingScalar=false;let scalarFailure:{id:string;issueCode:string}|undefined;
      for(const id of [...atomicBindings].sort()){
        const value=linearMutationResolver?.peekBinding?.(id)??declarationResolver?.peekBinding?.(id)??(!linearMutationResolver&&!hasUnevaluatedGeometryValue?declarationResolver?.resolveBinding(id):undefined);
        if(!value){pendingScalar=true;continue;}
        if(value.status==="error"){scalarFailure={id,issueCode:value.issueCode};break;}
      }
      if(scalarFailure&&!failedModuleInstanceIds.has(snapshot.instanceId)){
        errors.push({code:"module-demand-export-failed",elementId:snapshot.instanceId,elementName:elementsById.get(snapshot.instanceId)?.name??"const instance",missingDependencyId:scalarFailure.id,message:`計算専用Moduleの必要な値を評価できません。(${scalarFailure.issueCode})`});
      }
      const failed = [...completionIds, ...runtimeDescendantIds].some((id) => failedElementIds.has(id)||failedModuleInstanceIds.has(id)) || hasGeometryValueFailure||!!scalarFailure;
      // Consumers must see failure as soon as the body has failed, even when
      // private alias programs still need their ordinary completion/cleanup.
      if (failed) failedModuleInstanceIds.add(snapshot.instanceId);
      if ((hasUnevaluatedGeometryValue || pendingScalar) && (!failed || !moduleDemand?.isSparseTemplate(snapshot.instanceId))) continue;
      if (failed) {
        completedModuleInstanceIds.add(snapshot.instanceId);
        discardModuleInstanceGeometry(snapshot, runtimeDescendantIds, instancePath);
        capturedInstanceIds.add(snapshot.instanceId);
        continue;
      }
      const geometry = runtimeDescendantIds
        .map((id) => computedGeometry.get(id))
        .filter((value): value is ComputedGeometry => Boolean(value))
        .map((value) => structuredClone(value));
      instanceBaseGeometry.set(snapshot.instanceId, geometry);
      completedModuleInstanceIds.add(snapshot.instanceId);
      capturedInstanceIds.add(snapshot.instanceId);
    }
  };

  const pendingElements = evaluatedElements.filter((element) => !templateDescendantIds.has(element.id));
  const hasGeometryPropertyTimeline = Boolean(options.bindingVersions?.versions.some((version) =>
    isDocumentDependencyScheduledVersion(version) &&
    options.typedDependencyGraph && typedDependencyBindingHasActiveGeometryPrerequisite(
      options.typedDependencyGraph,
      version.bindingId,
      conditionalBranchSelections
    )
  ));
  if (geometryValueProgram.length > 0 && !linearMutationOrderingActive && !hasGeometryPropertyTimeline) {
    reorderPendingElements(pendingElements);
  }
  // Bind the observer at the existing scheduled-element boundary only for
  // the current Graph selection. Ordinary owners and their commit loop use
  // their original scheduler and resolver functions without inspection checks.
  const graphCarryRoot = graphCarry && graphLine && elementsById.get(graphLine.elementId);
  const graphCarryOwner = graphCarryRoot && options.forGroupMutationOwnerByElementId?.get(graphCarryRoot.id);
  const graphCarryPlan = graphCarry && graphCarryOwner?.ownerStatementId === graphCarry.ownerStatementId
    ? options.bindingVersions?.immutableForGroups?.get(graphCarry.ownerStatementId) : undefined;
  const graphCarryRow = graphCarryPlan?.geometryCarries?.find(carry => carry.bindingId === graphCarry?.carryBindingId);
  const graphCarryOrder = graphCarryRow && graphCarryPlan?.geometryCarries?.filter(
    carry => carry.nextSourceOrder === graphCarryRow.nextSourceOrder
  ).length === 1 ? graphCarryRow.nextSourceOrder : undefined;
  // Shared across all iterations and owner invocations of this selection.
  let remainingGeneratedCarryProbes = graphCarry?.generatedNextTemplateId ? 20_000 : 0;
  const evaluateGraphOrOrdinaryElement = graphCarry && graphCarryRoot?.type === "forGroup" &&
    graphCarryPlan?.ownerStatementId === graphCarry.ownerStatementId && graphCarryOrder !== undefined && runOrderedGeometryForGroup
    ? (element: CadElement) => {
      if (element !== graphCarryRoot) return evaluateRuntimeElement(element);
      const run = runOrderedGeometryForGroup!;
      runOrderedGeometryForGroup = (plan, executeStatement) => {
        if (plan.ownerStatementId !== graphCarry.ownerStatementId || !plan.onIterationComplete) {
          return run(plan, executeStatement);
        }
        graphCarryRuns++;
        graphCarryRetired = false;
        let committed = false;
        const completeIteration = plan.onIterationComplete;
        const outcome = run({
          ...plan,
          onIterationComplete: (...args) => {
            committed = false;
            const [, context] = args;
            const resolveNext = resolveCarryNext;
            resolveCarryNext = (target, order, binding, snapshot) => {
              const next = resolveNext(target, order, binding, snapshot);
              if (order === graphCarryOrder) {
                const template = graphCarry.generatedNextTemplateId;
                if (!template) {
                  committed = !!next && next.kind !== "unavailable" &&
                    (target.kind === undefined || target.kind === "drawable") && target.statementId === graphCarry.nextElementId;
                } else if (remainingGeneratedCarryProbes > 0 && next && next.kind !== "unavailable" &&
                    target.kind === "forGroupOccurrence" && target.index === null &&
                    target.templateElementId === template && target.statementId === graphCarry.nextElementId) {
                  --remainingGeneratedCarryProbes;
                  const iterationIndex = context.iterationIndex;
                  const exact = forGroupGeneratedElementId({
                    forGroupId: graphCarryRoot.id, templateElementId: template, iterationIndex
                  });
                  if (activeForGroupElementIdMap.get(template) === exact && computedGeometry.has(exact)) {
                    let row: (typeof forGroupGeneratedRows)[number] | undefined;
                    for (let index = forGroupGeneratedRows.length - 1;
                      index >= 0 && remainingGeneratedCarryProbes > 0; --index) {
                      --remainingGeneratedCarryProbes;
                      const candidate = forGroupGeneratedRows[index];
                      if (candidate?.generatedElementId !== exact) continue;
                      row = candidate;
                      break;
                    }
                    // This owner runs at the scheduled root of a Module
                    // caller, not as an occurrence of another for-group.
                    committed = row?.templateElementId === template && row.forGroupId === graphCarryRoot.id &&
                      row.iterationIndex === iterationIndex && row.occurrencePath?.length === 1 &&
                      row.occurrencePath[0]?.templateForGroupId === graphCarryRoot.id &&
                      row.occurrencePath[0]?.iterationIndex === iterationIndex;
                  }
                }
              }
              return next;
            };
            try { return completeIteration(...args); }
            finally { resolveCarryNext = resolveNext; }
          }
        }, executeStatement);
        graphCarryRetired = outcome === "completed" && committed;
        return outcome;
      };
      try { evaluateRuntimeElement(element); }
      finally { runOrderedGeometryForGroup = run; }
    }
    : evaluateRuntimeElement;

  // Only a selected request installs this dispatcher. The ordinary scheduler
  // calls the same worker directly; its drawable evaluation carries no root
  // legacy selector, source-value read, receipt state, or context spread.
  const legacyRoot = legacySelector && elementsById.get(legacySelector.elementId);
  const selectedRoot = legacyRoot && !legacyRoot.parentGroupId &&
    legacySelector.mode === (linearMutationEnabled ? "ordered" : "ordinary") &&
    (legacyRoot.type === "freePoint" ||
      (legacyRoot.type === "line" || legacyRoot.type === "polyline" || legacyRoot.type === "bezierCurve") && !linearMutationEnabled) &&
    !numericBindingEntriesByElementId?.get(legacyRoot.id)?.some(entry => entry.parameterKey === legacySelector.parameterKey)
    ? legacySelector : undefined;
  const evaluateScheduledElement = selectedRoot && legacyRoot ? (element: CadElement) => {
    if (element.id !== legacyRoot.id) return evaluateRuntimeElement(element);
    if (++legacyAttempts !== 1 || element !== legacyRoot) return evaluateRuntimeElement(element);
    const selected = selectedRoot;
    const legacyRaw = getParameterValue(element, selected.parameterKey) as NumericValue | undefined;
    const ordinaryEvaluate = evaluateRuntimeDrawable;
    let receipt: typeof legacyTerminal;
    evaluateRuntimeDrawable = (runtime, context, registries) => {
      if (runtime.id !== element.id) return ordinaryEvaluate(runtime, context, registries);
      const previous = computedGeometry.get(runtime.id);
      const errorCount = errors.length;
      const legacyOperand = getParameterValue(runtime, selected.parameterKey) as NumericValue | undefined;
      const legacyOperator = typeof legacyOperand === "object" && typeof legacyRaw === "object" &&
        legacyOperand.expression === legacyRaw.expression && !legacyRaw.resolvedReferences?.length && !legacyOperand.resolvedReferences?.length &&
        legacyOperand.expression.length === selected.rootSpan.end &&
        (selected.consumedOperand ? /^[0-9.(]/.test(legacyOperand.expression[selected.targetSpan.start] ?? "") :
          isNumericArithmeticOperator(legacyOperand.expression.slice(selected.targetSpan.start, selected.targetSpan.end)))
        ? selected : undefined;
      if (!legacyOperator) return ordinaryEvaluate(runtime, context, registries);
      ordinaryEvaluate(runtime, {
        ...context,
        observeLegacyPointCoordinate: {
          key: legacyOperator.parameterKey,
          operator: legacyOperator.targetSpan,
          ...(legacyOperator.consumedOperand ? { consumedOperand: true as const } : {}),
          applied: (reduction: { span: { start: number; end: number }; value: number }, coordinate: number) => {
            const geometry = computedGeometry.get(runtime.id);
            const key = legacyOperator.parameterKey;
            const polylineSlot = geometry?.kind === "polyline" ? legacyPolylineCoordinate(key) : undefined;
            const polylinePoint = geometry?.kind === "polyline" && polylineSlot
              ? (polylineSlot.index === 0 ? geometry.segments[0]?.start : geometry.segments[polylineSlot.index - 1]?.end)
              : undefined;
            const knot = geometry?.kind === "bezierCurve" ? legacyBezierCoordinate(key) : undefined;
            let committedKnotValue: number | undefined;
            if (geometry?.kind === "bezierCurve" && knot) {
              const indices = geometry.intermediateSlotIds?.flatMap((id, index) => id === knot.id ? [index] : []) ?? [];
              if (indices.length === 1) {
                const index = indices[0]!;
                const handles: unknown = "intermediateHandleParameters" in geometry &&
                  Array.isArray(geometry.intermediateHandleParameters) ? geometry.intermediateHandleParameters[index] : undefined;
                if (handles && typeof handles === "object" && "slotId" in handles && handles.slotId === knot.id) {
                  if (knot.field === "point:x" || knot.field === "point:y") {
                    const before = geometry.segments[index]?.end;
                    const after = geometry.segments[index + 1]?.start;
                    const anchorId = `${runtime.id}:intermediate:${knot.id}`;
                    const axis = knot.field === "point:x" ? "x" : "y";
                    if (before?.elementId === anchorId && after?.elementId === anchorId &&
                      Object.is(before[axis], after[axis])) committedKnotValue = before[axis];
                  } else {
                    const handleValue: unknown = Reflect.get(handles, knot.field);
                    if (typeof handleValue === "number" && Number.isFinite(handleValue)) committedKnotValue = handleValue;
                  }
                }
              }
            }
            const committedCoordinate = geometry?.kind === "point" && (key === "x" || key === "y") ? geometry[key] :
              geometry?.kind === "line" && key === "startPoint:x" ? geometry.start.x :
              geometry?.kind === "line" && key === "startPoint:y" ? geometry.start.y :
              geometry?.kind === "line" && key === "endPoint:x" ? geometry.end.x :
              geometry?.kind === "line" && key === "endPoint:y" ? geometry.end.y :
              polylinePoint && polylineSlot ? polylinePoint[polylineSlot.axis] : committedKnotValue;
            if (geometry && Object.is(committedCoordinate, coordinate)) {
              receipt = { geometry, coordinate, ...reduction };
            }
          }
        }
      }, registries);
      if (receipt && receipt.geometry !== previous && errors.length === errorCount) {
        legacyTerminal = receipt;
      }
    };
    try {
      evaluateRuntimeElement(element);
    } finally {
      evaluateRuntimeDrawable = ordinaryEvaluate;
    }
  } : evaluateGraphOrOrdinaryElement;

  let evaluationPosition = 0;
  refreshModuleDemand();
  const prioritizeDemand=()=>{
    if(!moduleDemand)return pendingElements.length>0;
    const selected=pendingElements.findIndex(element=>moduleDemand.allowsElement(element.id));
    if(selected<0)return false;
    if(selected>0)pendingElements.unshift(pendingElements.splice(selected,1)[0]!);
    return true;
  };
  pendingScheduler: while (prioritizeDemand()) {
    let element: CadElement;
    while (true) {
      refreshDemandBindingSchedule();
      const nextElement = pendingElements[0]!;
      const nextSourceExecutionPosition = options.scalarExecutionPositionByElementId?.get(nextElement.id) ??
        options.statementInfoByElementId?.get(nextElement.id)?.statementIndex ??
        evaluationPosition;
      const firstActivation = activateReadyConditionalControllers(nextSourceExecutionPosition, nextElement);
      if (firstActivation.changed) {
        if (firstActivation.nonStyleActivated || !linearMutationOrderingActive) reorderPendingElements(pendingElements);
        if (!prioritizeDemand()) break pendingScheduler;
        continue;
      }
      const nextRank = geometryValueEndpointRankById.get(`element:${pendingElements[0]!.id}`) ?? evaluationPosition;
      const nextSourceOrder = options.scalarExecutionPositionByElementId?.get(pendingElements[0]!.id) ??
        options.statementInfoByElementId?.get(pendingElements[0]!.id)?.statementIndex ??
        evaluationPosition;
      evaluateGeometryValuesThrough(nextRank, nextSourceOrder, conditionalBranchSelections);
      refreshDemandBindingSchedule();
      const lastActivation = activateReadyConditionalControllers(nextSourceOrder, pendingElements[0]!);
      if (lastActivation.changed) {
        // Style activation can update the dependency graph without advancing a scoped source timeline.
        if (lastActivation.nonStyleActivated || !linearMutationOrderingActive) reorderPendingElements(pendingElements);
        if (!prioritizeDemand()) break pendingScheduler;
        continue;
      }
      element = pendingElements.shift()!;
      evaluationPosition += 1;
      break;
    }
    // Apply clauses between declarations before the later declaration observes
    // the owner's geometry. Statement positions are integer indexes, so the
    // half-step excludes the current declaration itself.
    evaluateReadyTransformationRecipes();
    evaluateScheduledElement(element);
    refreshModuleDemand();
    evaluateReadyTransformationRecipes();
  }

  retainedScopedOrdinalEvents.failRemaining();
  evaluateGeometryValuesThrough(Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, conditionalBranchSelections);
  evaluateReadyTransformationRecipes();
  captureReadyModuleInstanceBases();

  const linearFinal = linearMutationResolver
    ? linearMutationResolver.finalize({
      kind: "beforeStatement",
        sourceOrder: Number.POSITIVE_INFINITY,
        dependencyExecutionPosition: Number.POSITIVE_INFINITY
      }, dependencyScheduledPrerequisiteVersionIdsByVersionId)
    : undefined;
  const computedScalarBindings = linearFinal?.resultsByBindingId ?? declarationResolver?.finalize(moduleDemand?.allowsBinding).resultsByBindingId;
  // Demand may grow after a controller reads an already evaluated export.
  // The instance completion fence is provisional until all actual demands are
  // known. Withdraw earlier consumers through the same active compiler graph;
  // never retain geometry computed from a subsequently failed instance.
  if(moduleDemand)captureReadyModuleInstanceBases();
  const withdrawnEndpoints = new Set<string>();
  if (moduleDemand && options.typedDependencyGraph) {
    const pending = [...failedModuleInstanceIds].filter(id => moduleDemand.sparseInstanceIds.has(id))
      .map(id => `module-occurrence:module-occurrence:${id}`);
    const readers = new Map<string, Set<string>>();
    // Generated calls have no document-wide completion. Seed the same
    // withdrawal walk with concrete calls and their executed members.
    const failures = new Set([...failedGeneratedCalls, ...errors.map(error => error.elementId)]);
    for (const row of forGroupGeneratedRows) {
      if (!failures.has(row.generatedElementId)) continue;
      for (const snapshot of instanceSnapshots) {
        if (!moduleDemand.sparseInstanceIds.has(snapshot.instanceId) ||
            (snapshot.instanceId !== row.templateElementId && !snapshot.descendantIds.includes(row.templateElementId))) continue;
        const call = forGroupGeneratedRows.find(candidate => candidate.templateElementId === snapshot.instanceId &&
          moduleDemand.inOccurrence(row, candidate));
        if (!call) continue;
        pending.push(`element:${call.generatedElementId}`);
        for (const member of forGroupGeneratedRows) {
          if (snapshot.descendantIds.includes(member.templateElementId) && moduleDemand.inOccurrence(member, call))
            pending.push(`element:${member.generatedElementId}`);
        }
      }
    }
    if (pending.length) {
      const versionBindings = new Map(options.bindingVersions?.versions.map(v => [`version:${v.id}`, v.bindingId]));
      const memberOwners = new Map(instanceSnapshots.filter(s => moduleDemand.sparseInstanceIds.has(s.instanceId))
        .flatMap(s => s.descendantIds.map(id => [id, s.instanceId] as const)));
      const link = (key: string, id: string) => {
        if (!readers.has(key)) readers.set(key, new Set());
        readers.get(key)!.add(id);
      };
      for (const [id, inputs] of actualReads!.inputs) for (const input of inputs) {
        link(input, id);
        const binding = input.startsWith("binding:") ? input.slice("binding:".length) : versionBindings.get(input);
        const owner = binding
          ? options.typedDependencyGraph.moduleBindingOwnerById?.get(binding)
          : input.startsWith("element:") ? memberOwners.get(input.slice("element:".length)) : undefined;
        if (owner) link(`module-occurrence:module-occurrence:${owner}`, id);
      }
    }
    const graph=options.typedDependencyGraph;
    const withdraw=(pending:string[],visited:Set<string>)=>{
      while (pending.length) {
        const key = pending.pop()!;
        if (visited.has(key)) continue;
        visited.add(key);
        for (const id of readers.get(key) ?? []) pending.push(id);
        for (const edge of graph.reverseByEndpointId.get(key) ?? []) {
          if (!graphEdgeIsActive(edge) || !moduleDemand.allowsWithdrawalEndpoint(edge.from)) continue;
          const source = edge.from;
          const endpoint = typedDependencyEndpointId(source);
          // Snapshot-reader and geometry loop summaries are scheduling fences.
          // The selected inputs above already identify the actual consumers.
          if (source.kind === "element" && actualReads!.geometryCarryOwners.has(source.id)) continue;
          if (edge.moduleCompletion === "snapshot-reader" || actualReads!.carryInput(endpoint) !== endpoint) continue;
          // Output and predecessor edges are scheduling summaries. Follow
          // the concrete publications above, including skipped checkpoints.
          if (edge.to.kind === "transformation-recipe" &&
              (source.kind === "geometry-stage" || source.kind === "transformation-recipe")) continue;
          // Recipe scalar prerequisites include both arms of lazy arguments.
          // Only the executed lookup belongs to the invocation.
          if (source.kind === "transformation-recipe" && edge.to.kind === "binding") continue;
          pending.push(endpoint);
          if (source.kind === "module-occurrence") failedModuleInstanceIds.add(source.id.replace(/^module-occurrence:/, ""));
          if (source.kind === "style-property")
            pending.push(`element:${source.ownerId}`);
        }
      }
    };
    withdraw(pending,withdrawnEndpoints);
    const withdrawnIds = new Set([...withdrawnEndpoints].filter(key => key.startsWith("element:")).map(key => key.slice("element:".length)));
    // Final publication is a sink. Feeding it back into construction would
    // invalidate base and every preceding prefix of the same owner.
    const unpublished = new Set(withdrawnIds);
    for (const id of computedGeometry.keys()) if (withdrawnEndpoints.has(ActualReads.stageEndpoint(id))) unpublished.add(id);
    for (const id of [...unpublished].sort()) {
      if (computedGeometry.delete(id)) {
        errors.push({elementId:id,elementName:runtimeElementsById.get(id)?.name??id,missingDependencyId:id,message:"参照先の計算専用Moduleが評価できません。"});
      }
      preMutationGeometry.delete(id);
      baseTransformationGeometry.delete(id);
      mirrorCopyPreviews.delete(id);
      failedElementIds.add(id);
    }
    for (const key of transformationStageGeometry.keys()) {
      if (withdrawnEndpoints.has(`geometry-stage:${key}`) || withdrawnIds.has(key.split("\u0000", 1)[0]!))
        transformationStageGeometry.delete(key);
    }
    for (const key of computedGeometryValues.keys()) if (withdrawnEndpoints.has(`geometry-value:${key}`)) computedGeometryValues.delete(key);
    for (const key of explicitNoneGeometryValues.keys()) if (withdrawnEndpoints.has(`geometry-value:${key}`)) explicitNoneGeometryValues.delete(key);
    for(let i=geometryMutationExecutions.length-1;i>=0;i--){
      const execution=geometryMutationExecutions[i]!;
      if(unpublished.has(execution.mutationElementId)||execution.targetElementIds.some(id=>unpublished.has(id)))geometryMutationExecutions.splice(i,1);
    }
  }
  const unavailableModuleScalarBindingIds = new Set<BindingId>([...withdrawnEndpoints].filter(key=>key.startsWith("binding:")).map(key=>key.slice("binding:".length)));
  const unavailableModuleSnapshots = instanceSnapshots.filter((snapshot) =>
    failedModuleInstanceIds.has(snapshot.instanceId) || conditionInactiveElementIds.has(snapshot.instanceId) ||
    !moduleInstanceIdsWithinEvaluationLimit.has(snapshot.instanceId)
  );
  const bindingIdsToWithhold = new Set<BindingId>([
    ...(computedScalarBindings?.keys() ?? []),
    ...(options.bindingVersions?.versions.map((version) => version.bindingId) ?? [])
  ]);
  for (const snapshot of unavailableModuleSnapshots) {
    const instancePath = snapshot.instancePath ?? options.moduleMaterialization?.runtimeIdentityByElementId.get(snapshot.instanceId)?.path ??
      options.moduleMaterialization?.originByRuntimeElementId.get(snapshot.instanceId)?.instancePath ?? [];
    discardModuleInstanceGeometry(snapshot, forGroupGeneratedRows
      .filter(row => snapshot.descendantIds.includes(row.templateElementId)).map(row => row.generatedElementId), instancePath);
    if (instancePath.length > 0) {
      const localBindingPrefix = `module-binding:${encodeIdentityTuple(["local", ...instancePath])}`;
      for (const bindingId of bindingIdsToWithhold) {
        if (bindingId.startsWith(localBindingPrefix)) unavailableModuleScalarBindingIds.add(bindingId);
      }
    }

    const localBindingPrefix = `module-binding:${encodeIdentityTuple(["local", ...instancePath])}`;
    const pending = (options.typedDependencyGraph?.edges ?? [])
      .flatMap((edge) => [edge.from, edge.to])
      .filter((endpoint) => endpoint.kind === "binding" && endpoint.id.startsWith(localBindingPrefix))
      .map((endpoint) => typedDependencyEndpointId(endpoint));
    const visited = new Set<string>();
    while (pending.length > 0) {
      const endpointId = pending.pop()!;
      if (visited.has(endpointId)) continue;
      visited.add(endpointId);
      for (const edge of options.typedDependencyGraph?.reverseByEndpointId.get(endpointId) ?? []) {
        if (!graphEdgeIsActive(edge) || edge.from.kind !== "binding") continue;
        unavailableModuleScalarBindingIds.add(edge.from.id);
        pending.push(typedDependencyEndpointId(edge.from));
      }
    }
  }
  const publishedComputedScalarBindings = computedScalarBindings
    ? new Map([...computedScalarBindings].filter(([bindingId, evaluation]) =>
      !unavailableModuleScalarBindingIds.has(bindingId) || evaluation.status !== "ok"
    ))
    : undefined;
  const publishedComputedScalarBindingVersions = linearFinal
    ? new Map([...linearFinal.historyByVersionId].filter(([id, history]) =>
      (!unavailableModuleScalarBindingIds.has(history.bindingId) && !withdrawnEndpoints.has(`version:${id}`) &&
        !actualReads?.withdrawn(history.bindingId, withdrawnEndpoints)) || history.evaluation?.status !== "ok"
    ))
    : undefined;

  if (generatedRequest && admittedGenerated && generatedReceipts && localLoopInspectionResult) {
    const terminal = localLoopInspectionResult;
    if (sameLocalLoopInspectionSelector(terminal.selector, generatedLegacyRangeTerminalSelector(admittedGenerated))) {
      const rows = terminal.rows.flatMap(row => {
        const receipt = generatedReceipts.get(row.ordinal);
        const terminalMatches = admittedGenerated.executionMode === "ordered"
          ? row.route === "ordered" && row.terminal === "committed"
          : row.route === "generic" && row.terminal === "retired";
        if (!terminalMatches || !receipt ||
            receipt.binder !== row.binder || computedGeometry.get(receipt.generatedElementId) !== receipt.geometry) return [];
        return [generatedLegacyRowForPayload(receipt)];
      });
      generatedRequest.complete({ target: admittedGenerated, rows,
        status: generatedReceiptTruncated ? "truncated" : terminal.status });
    }
  }

  let inspectionResult;
  if (textRawSelector) {
    const terminal = textRawTerminal;
    inspectionResult = textRawAttempts === 1 && terminal && computedGeometry.get(textRawSelector.elementId) === terminal.geometry
      ? parseScalarInspectionResult({selector:textRawSelector,status:"ok",ownerRoot:{kind:"number",value:terminal.root},
          nodes:[{path:[],span:terminal.span,value:{kind:"number",value:terminal.value}}]}) : undefined;
    inspectionResult ??= {selector:textRawSelector,status:"unavailable",reason:"not-provable"} as const;
  } else if (legacySelector) {
    const terminal = legacyTerminal;
    inspectionResult = legacyAttempts === 1 && terminal &&
      computedGeometry.get(legacySelector.elementId) === terminal.geometry
      ? parseScalarInspectionResult({ selector: legacySelector, status: "ok",
          ownerRoot: { kind: "number", value: terminal.coordinate },
          nodes: [{ path: [], span: terminal.span, value: { kind: "number", value: terminal.value } }] })
      : undefined;
    inspectionResult ??= { selector: legacySelector, status: "unavailable", reason: "not-provable" } as const;
  } else if (inspection && transformationInspection) {
    const committed = committedTransformationInspection;
    const survived = committed && committed.targets.every(target => isLineLikeGeometry(computedGeometry.get(target.ownerId))) &&
      committed.checkpoints.every(({ key, geometry }) => transformationStageGeometry.get(key) === geometry);
    inspectionResult = inspection.result(survived ? committed.value : undefined);
  } else if (inspection && inspectionSelector?.ownerKind !== undefined) {
    inspectionResult = inspection.result(publishedDrawableInspection);
  } else if (inspection && inspectionSelector?.ownerKind === undefined && inspectionSelector) {
    const binding = publishedComputedScalarBindings?.get(inspectionSelector.bindingId);
    const terminalsProven = !graphLine || (!graphCarry || graphCarryRetired && graphCarryRuns === 1) &&
      graphLine.selectedModuleInstanceIds.every(instanceId =>
        instanceBaseGeometry.has(instanceId) && evaluatedElementIds.has(instanceId) &&
        effectiveEnabledIds.has(instanceId) && !conditionInactiveElementIds.has(instanceId));
    if (inspectionSelector.mode === "ordinary") {
      inspectionResult = inspection.result(terminalsProven && !linearMutationEnabled ? binding : undefined);
    } else {
      const version = publishedComputedScalarBindingVersions?.get(inspectionSelector.versionId);
      const evaluation = version?.evaluation;
      const corroborated = version?.status === "executed" &&
        version.bindingId === inspectionSelector.bindingId && version.statementId === inspectionSelector.statementId &&
        evaluation?.status === "ok" && !unavailableModuleScalarBindingIds.has(inspectionSelector.bindingId) &&
        (!binding || binding.status === "ok" &&
          binding.type.kind === evaluation.type.kind && binding.value.kind === evaluation.value.kind &&
          "value" in binding.value && "value" in evaluation.value && Object.is(binding.value.value, evaluation.value.value));
      inspectionResult = inspection.result(terminalsProven && corroborated ? evaluation : undefined);
    }
  }

  if (orderedVisibilityValues.size || orderedEnabledEntries.size) {
    const finalDrawingRuntime = effectiveDrawingModifierRuntimeById(
      gateElements.map(element => {
        const visible = orderedVisibilityValues.get(element.id);
        const enabled = orderedEnabledEntries.has(element.id)
          ? orderedEnabledValues.get(element.id) ?? false : undefined;
        return {
          ...element,
          ...(enabled === undefined ? {} : { enabled }),
          ...(visible === undefined ? {} : { visible })
        };
      }),
      options.drawingModifiers
    );
    const finalActivities = effectiveElementActivityByRuntime(finalDrawingRuntime);
    const finalResolutions = effectiveDrawingModifierResolutionsByRuntime(finalDrawingRuntime);
    effectiveVisibleIds.clear();
    for (const element of elements) {
      const resolution = finalResolutions.get(element.id);
      if (resolution) effectiveDrawingModifierResolutions.set(element.id, resolution);
      const visible = evaluatedElementIds.has(element.id) &&
        activityAllowsDrawing(effectiveElementActivity(element, finalActivities).activity) &&
        resolution?.visible.value !== false;
      if (visible) effectiveVisibleIds.add(element.id);
    }
    // Replay the earlier admissions, not the loop or any scalar. Traversal
    // records a nested loop before any of its evaluated children.
    for (const { id, loopId, templateId } of orderedGeneratedVisibility) {
      if (effectiveVisibleIds.has(loopId) && effectiveVisibleIds.has(templateId) &&
          effectiveEnabledIds.has(id) && !conditionInactiveElementIds.has(id)) {
        effectiveVisibleIds.add(id);
      }
    }
  }

  // Generated ids are runtime identities. Their style semantics belong to
  // the source template, so use the evaluator-owned structured relationship
  // instead of inferring a template from the generated id string.
  for (const row of forGroupGeneratedRows) {
    const stroke = effectiveDrawingModifierStrokes.get(row.templateElementId);
    if (stroke) effectiveDrawingModifierStrokes.set(row.generatedElementId, { ...stroke, color: { ...stroke.color } });
    const resolution = effectiveDrawingModifierResolutions.get(row.templateElementId);
    if (resolution) effectiveDrawingModifierResolutions.set(row.generatedElementId, structuredClone(resolution));
  }

  // Paint materialization consumes the same typed property demand as scalar
  // reads; the maps below only publish its outcome to the existing hosts.
  if (options.drawingModifiers?.some(modifier => modifier.paintReads)) {
    const templateByGeneratedId = new Map(forGroupGeneratedRows.map(row => [row.generatedElementId, row.templateElementId]));
    const paintTargetIds = new Set([...computedGeometry.keys(), ...mirrorCopyPreviews.keys()]);
    for (const elementId of paintTargetIds) {
      const templateId = templateByGeneratedId.get(elementId) ?? elementId;
      const geometry = computedGeometry.get(elementId);
      const runtime = drawingModifierRuntime.get(templateId);
      const existing = effectiveDrawingModifierResolutions.get(elementId);
      if (!runtime || !existing) continue;
      let resolution = existing;
      for (const key of ["color", "fill"] as const) {
        if (!runtime.paintReads[key]) continue;
        const result = resolveDependentStylePaint({
          geometry: geometryRuntime, sourceOrder: Number.POSITIVE_INFINITY,
          resolveOccurrenceIndex: (expression, order) => evaluateOccurrenceIndexForEvaluation(
            expression, order, scalarBindingLookupFor([])
          )
        }, elementId, runtime, key);
        if (!result.ok || (key === "color" && (result.paint === null || result.paint.kind === "none"))) {
          const element = runtimeElementsById.get(elementId) ?? elementsById.get(templateId);
          if (element) {
            const read = runtime.paintReads[key]?.read;
            const message = read?.kind === "reference"
              ? `${geometry?.name ?? element.name} の Style ${key}「${read.name}」を評価できません。#RRGGBB または none が必要です。`
              : `${geometry?.name ?? element.name} の実効Style ${key} を評価できません。`;
            errors.push(geometryError(element, message));
          }
          continue;
        }
        if (key === "fill") {
          resolution = { ...resolution, fill: { value: result.paint, winner: result.winner } };
        } else if (result.paint && result.paint.kind !== "none") {
          resolution = { ...resolution, color: { value: result.paint, winner: result.winner } };
          const stroke = effectiveDrawingModifierStrokes.get(elementId);
          if (stroke) effectiveDrawingModifierStrokes.set(elementId, { ...stroke, color: result.paint });
        }
      }
      if (resolution !== existing) effectiveDrawingModifierResolutions.set(elementId, resolution);
    }
  }

  // A self-intersecting closed path remains valid geometry and keeps its
  // stroke, but an active fill is suppressed. The evaluator owns warnings,
  // so record this semantic once per runtime geometry for later hosts.
  for (const [elementId, geometry] of computedGeometry) {
    const resolution = effectiveDrawingModifierResolutions.get(elementId);
    if (!resolution?.fill.value || resolution.fill.value.kind === "none") continue;
    if (!isFillEligibleClosedPath(geometry) || !isSelfIntersectingClosedPath(geometry)) continue;
    warnings.push({
      elementId,
      elementName: geometry.name,
      message: `${geometry.name} の塗りつぶしは自己交差する閉じたパスでは表示されません。`
    });
  }

  const resolvedMirrorCopyPreviews = new Map<ElementId, MirrorCopyPreview>();
  const mirrorCopyTemplates = new Map(forGroupGeneratedRows.map(row => [row.generatedElementId, row.templateElementId]));
  for (const [ownerId, preview] of mirrorCopyPreviews) {
    const ownerDeclarationId = mirrorCopyTemplates.get(ownerId) ?? ownerId;
    const owner = effectiveDrawingModifierResolutions.get(ownerId);
    const declaration = elementsById.get(ownerDeclarationId);
    if (!owner || !declaration) continue;
    const groups = preview.groups.map(group => {
      const source = group.sourceElementId === undefined ? owner : effectiveDrawingModifierResolutions.get(group.sourceElementId);
      return source && resolveMirrorCopyGroupPaint(group, source, owner, ownerDeclarationId);
    });
    if (groups.some(group => !group)) {
      errors.push(geometryError(declaration, `${declaration.name} の鏡映元のスタイルを解決できません。`));
      continue;
    }
    if (groups.some(group => group?.suppressedFill)) {
      warnings.push({
        elementId: ownerId,
        elementName: declaration.name,
        message: `${declaration.name} の塗りつぶしは自己交差する閉じたパスでは表示されません。`
      });
    }
    resolvedMirrorCopyPreviews.set(ownerId, { groups: groups.flatMap(group => group ? [group.group] : []) });
  }

  const computedGeometryValuesInProgramOrder = new Map(computedGeometryValues);
  computedGeometryValuesInProgramOrder.clear();
  for (const entry of geometryValueProgram) {
    const key = geometryValueOccurrenceKey(entry.occurrence);
    const value = computedGeometryValues.get(key);
    if (value) computedGeometryValuesInProgramOrder.set(key, value);
  }
  const runtimeOnlyGeometryValues = [...computedGeometryValues]
    .filter(([key]) => !computedGeometryValuesInProgramOrder.has(key))
    .sort(([, left], [, right]) => compareGeometryValueOccurrences(left.occurrence, right.occurrence));
  for (const [key, value] of runtimeOnlyGeometryValues) computedGeometryValuesInProgramOrder.set(key, value);
  computedGeometryValues.clear();
  for (const [key, value] of computedGeometryValuesInProgramOrder) computedGeometryValues.set(key, value);
  const geometryValueProgramOrder = new Map(geometryValueProgram.map((entry, index) => [
    geometryValueOccurrenceKey(entry.occurrence),
    index
  ] as const));
  const publishedGeometryValueErrors = [...retiredGeometryValueErrors, ...geometryValueErrors];
  publishedGeometryValueErrors.sort((left, right) =>
    (geometryValueProgramOrder.get(geometryValueOccurrenceKey(left.occurrence)) ?? Number.MAX_SAFE_INTEGER) -
    (geometryValueProgramOrder.get(geometryValueOccurrenceKey(right.occurrence)) ?? Number.MAX_SAFE_INTEGER)
  );
  const instanceBaseGeometryInSnapshotOrder = new Map<ElementId, ComputedGeometry[]>();
  for (const snapshot of instanceSnapshots) {
    const geometry = instanceBaseGeometry.get(snapshot.instanceId);
    if (geometry) instanceBaseGeometryInSnapshotOrder.set(snapshot.instanceId, geometry);
  }

  // Captures can retire before a different demanded member fails. Keep
  // the spent budget, but publish no values from an unavailable owner.
  const publishLoop = (result: LocalLoopInspectionResult): LocalLoopInspectionResult => {
    const id = result.selector.moduleInstanceId;
    if (!id || !moduleDemand?.sparseInstanceIds.has(id)) return result;
    if (unavailableModuleSnapshots.some(snapshot => snapshot.instanceId === id))
      return { ...result, failed: true, rows: [] };
    const failed = forGroupGeneratedRows.filter(row => row.templateElementId === id &&
      withdrawnEndpoints.has(`element:${row.generatedElementId}`));
    if (!failed.length) return result;
    return { ...result, failed: true, rows: result.rows.filter(row => !failed.some(call =>
      call.occurrencePath.every((step, index) => step.iterationIndex === row.path?.[index]?.ordinal))) };
  };
  if (localLoopInspectionResult) localLoopInspectionResult = publishLoop(localLoopInspectionResult);
  const moduleLoopInspectionBatchResult = batchCapture?.finish();
  if (moduleLoopInspectionBatchResult && moduleDemand) {
    const batch = moduleLoopInspectionBatchResult;
    let generatedSite = 0;
    batch.results = batch.results.map(child => {
      const published = publishLoop(child);
      const site = child.selector.ancestor ? ++generatedSite : 0;
      if (published !== child && batch.siblingGroup) {
        batch.siblingGroup.terminals[site]!.retained = published.rows.length;
        if (site) {
          const retained = new Map<number, number>();
          for (const row of published.rows) {
            const ordinal = row.path![0]!.ordinal;
            retained.set(ordinal, (retained.get(ordinal) ?? 0) + 1);
          }
          batch.siblingGroup.perOuter = batch.siblingGroup.perOuter.map(([a,b,c,d], i) =>
            site === 1 ? [a, retained.get(i) ?? 0, c, d] : [a, b, c, retained.get(i) ?? 0]);
        }
      }
      return published;
    });
    batch.failed = batch.results.some(child => child.failed);
  }
  const calculationOnlyElementIds=moduleDemand?.calculationOnlyElementIds(forGroupGeneratedRows);
  if(calculationOnlyElementIds)for(const id of calculationOnlyElementIds)effectiveVisibleIds.delete(id);
  for(const id of consumedGeometryInputs.keys())if(!computedGeometry.has(id))consumedGeometryInputs.delete(id);
  return {
    computedGeometry,
    ...(consumedGeometryInputs.size?{consumedGeometryInputs}:{}),
    mirrorCopyPreviews: resolvedMirrorCopyPreviews,
    computedGeometryValues,
    transformationStageGeometry,
    geometryValueErrors: publishedGeometryValueErrors,
    preMutationGeometry,
    geometryMutationExecutions,
    instanceBaseGeometry: instanceBaseGeometryInSnapshotOrder,
    errors,
    warnings,
    evaluatedElementIds,
    evaluationLimitIndex,
    effectiveVisibleElementIds: effectiveVisibleIds,
    ...(calculationOnlyElementIds?{calculationOnlyElementIds}:{}),
    effectiveEnabledElementIds: effectiveEnabledIds,
    effectiveDrawingModifierStrokes,
    effectiveDrawingModifierResolutions,
    conditionInactiveElementIds,
    conditionEvaluationTraces,
    ...(conditionalBranchSelections.size?{dependencyActivationSelections:conditionalBranchSelections}:{}),
    forGroupGeneratedRows,
    ...(moduleParameterOccurrences.size ? { moduleParameterOccurrences } : {}),
    ...(inspectionResult ? { inspectionResult } : {}),
    ...(moduleLoopInspectionBatchResult ? { moduleLoopInspectionBatchResult } : {}),
    ...(!admittedGenerated && localLoopInspectionResult && (!localLoopRequest?.ancestor || nestedParentInvocations === 1)
      ? { localLoopInspectionResult } : {}),
    ...(publishedComputedScalarBindings ? { computedScalarBindings: publishedComputedScalarBindings } : {}),
    ...(publishedComputedScalarBindingVersions ? { computedScalarBindingVersions: publishedComputedScalarBindingVersions } : {})
  };
};
