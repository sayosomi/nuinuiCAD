import {generatedOrdinalRoster,hasUniqueGeneratedOrdinal,type ScopedGeneratedExpectedCounts} from "./generatedOrdinalRows";
import type { ScalarInspectionCapture } from "../scalars/scalarInspection";
import type { CadElement, ComputedGeometry, ElementId } from "../types/geometry";
import type { ComputedGeometryValue } from "./evaluationTypes";
import { geometryValuePoint } from "./geometryValueKernels";
import { geometryValueOccurrenceKey, scalarTypeOfDslValueType } from "@nuinuicad/nui-language";
import type { GeometryValueOccurrenceKey, GeometryValueOccurrence, GeometryValueProgramEntry } from "@nuinuicad/nui-language";
import { computedReferencePathValue } from "./numericExpressions";
import { resolveDerivedPoint } from "../model/pointAnchors";
import { getParameterValue } from "@nuinuicad/nui-language";
import type { BindingReadPosition, BindingVersionGraph, BindingVersionId } from "@nuinuicad/nui-language";
import {
  createLazyScalarProgramEvaluator,
  finalizeScalarProgramEvaluation,
  createScalarProgramCollectionResolver,
  type ScalarProgramEvaluation,
  type ScalarProgramCollectionSnapshot
} from "../scalars/declarationEvaluator";
import {
  createIncrementalLinearMutationEvaluator,
  type ForGroupExecutionExecutionContext,
  type ForGroupExecutionExecutionPlan,
  type ForGroupExecutionStatement,
  type LinearMutationEvaluation,type IncrementalLinearMutationEvaluator
} from "../scalars/linearMutationEvaluator";
import type { ForGroupExecutionRunOutcome } from "@nuinuicad/nui-language";
import type { ScalarProgram, ScalarProgramCollection, ScalarProgramStatement } from "@nuinuicad/nui-language";
import type { BindingId } from "@nuinuicad/nui-language";
import type { ScalarEvaluation, ScalarExpressionResolvedOptionalMemberTarget, ScalarExpressionType } from "@nuinuicad/nui-language";
import type { ScalarExpressionResolvedGeometryTarget, TypedScalarGeometryPropertyReferenceNode, TypedScalarExpression } from "@nuinuicad/nui-language";
import {
  evaluateTypedExpression,
  indexedConstructionInputTarget,
  GeometryMaterializationDemand,
  type GeometryMaterializationService,
  type GeometryBuiltinTargetLookupResult,
  type GeometryCollectionEndpointLookupResult,
  type ScalarEvaluationEnvironment
} from "../scalars/expressionEvaluator";
import type { EffectiveDrawingModifierResolution, EffectiveDrawingModifierRuntime, EffectiveElementActivity } from "@nuinuicad/nui-language";
import type { GeometryInputCollectionNode, GeometryInputTarget } from "../types/geometry";
import { scalarExpressionTypesEqual, styleOriginValueSelector, styleRuntimePropertyType, transformationStageKey } from "@nuinuicad/nui-language";

export type ScalarIterationInspectionObserver = {
  capture?: ScalarInspectionCapture;
  onStableCache: (peek: (bindingId: BindingId) => ScalarEvaluation | undefined) => void;
};

/**
 * A scalar-program binding resolver for one compiled nui 1 document.
 */
export type ScalarBindingResolver = {
  resolveBinding: (bindingId: BindingId) => ScalarEvaluation;
  peekBinding?:(bindingId:BindingId)=>ScalarEvaluation|undefined;
  forIteration?: (
    activeIterationBindingIds: ReadonlySet<BindingId>,
    binders: ReadonlyMap<BindingId, ScalarEvaluation>,
    observer?: ScalarIterationInspectionObserver
  ) => (bindingId: BindingId) => ScalarEvaluation;
  resolveGeometryCollectionEndpoint?: (
    target: Extract<ScalarExpressionResolvedGeometryTarget, { kind: "geometryCollectionIndex" }>,
    index: number,
    sourceOrder: number,
    frameLookup?: ScalarEvaluationEnvironment["lookupBinding"]
  ) => GeometryCollectionEndpointLookupResult;
  resolveCollectionIndex?: (
    collectionValueId: string,
    index: number,
    elementType: ScalarExpressionType,
    collectionLength: number | null,
    targetSourceOrder: number,
    sourceOrder: number,
    localBindings?:ReadonlyMap<BindingId,ScalarEvaluation>
  ) => ScalarEvaluation;
  resolveCollectionRecordField?: (
    collectionValueId: string,
    index: number,
    field: { recordStatementId: string; fieldIndex: number; type: import("@nuinuicad/nui-language").ScalarExpressionType;fieldPath?:readonly {recordStatementId:string;fieldIndex:number}[] },
    sourceOrder: number,
    snapshot?:import("../scalars/declarationEvaluator").ScalarProgramCollectionSnapshot
  ) => ScalarEvaluation;
  selectRecordIterationSource?:import("../scalars/declarationEvaluator").ScalarProgramCollectionResolver["selectRecordIterationSource"];
  resolveCollectionLength?: (collectionValueId: string, sourceOrder: number,localBindings?:ReadonlyMap<BindingId,ScalarEvaluation>) => number | undefined;
  resolveCollectionLengthEvaluation?: (
    collectionValueId: string,
    sourceOrder: number,
    localBindings?:ReadonlyMap<BindingId,ScalarEvaluation>
  ) => number | Extract<ScalarEvaluation, { status: "error" }> | undefined;
  resolveOptionalMember?: (
    target: ScalarExpressionResolvedOptionalMemberTarget,
    type: import("@nuinuicad/nui-language").ScalarExpressionType,
    sourceOrder: number
  ) => ScalarEvaluation;
  resolveGeometryCollectionLength?: (collectionValueId: string, sourceOrder: number, frameLookup?: (bindingId: BindingId) => ScalarEvaluation, onRangeSourceError?: (issueCode: string) => void) => number | undefined;
  finalize: (demanded?:(bindingId:BindingId)=>boolean) => ScalarProgramEvaluation;
};

export type LinearScalarBindingResolver = {
  setModuleDemand:(sparse:ReadonlySet<BindingId>,demanded:ReadonlySet<BindingId>)=>void;
  advanceTo: (
    position: BindingReadPosition,
    dependencyReadyVersionIds?: ReadonlySet<BindingVersionId>,
    dependencyScheduledPrerequisiteVersionIdsByVersionId?: ReadonlyMap<BindingVersionId, readonly BindingVersionId[]>
  ) => void;
  registerConditionalResult: (ownerStatementId: string, branch: "then" | "else" | null) => void;
  hasCollectionCarrySnapshot:IncrementalLinearMutationEvaluator["hasCollectionCarrySnapshot"];
  retainOrderedFrame:IncrementalLinearMutationEvaluator["retainOrderedFrame"];
  withRetainedOrderedFrame:IncrementalLinearMutationEvaluator["withRetainedOrderedFrame"];
  resolveBinding: (bindingId: BindingId) => ScalarEvaluation;
  peekBinding?:(bindingId:BindingId)=>ScalarEvaluation|undefined;
  resolveGeometryCollectionEndpoint?: ScalarBindingResolver["resolveGeometryCollectionEndpoint"];
  resolveCollectionIndex?: ScalarBindingResolver["resolveCollectionIndex"];
  resolveCollectionRecordField?: ScalarBindingResolver["resolveCollectionRecordField"];
  selectRecordIterationSource?:ScalarBindingResolver["selectRecordIterationSource"];
  resolveCollectionLength?: ScalarBindingResolver["resolveCollectionLength"];
  resolveCollectionLengthEvaluation?: ScalarBindingResolver["resolveCollectionLengthEvaluation"];
  resolveOptionalMember?: ScalarBindingResolver["resolveOptionalMember"];
  resolveGeometryCollectionLength?: ScalarBindingResolver["resolveGeometryCollectionLength"];
  finalize: (
    position: BindingReadPosition,
    dependencyScheduledPrerequisiteVersionIdsByVersionId?: ReadonlyMap<BindingVersionId, readonly BindingVersionId[]>
  ) => LinearMutationEvaluation;
  runForGroup: (
    plan: ForGroupExecutionExecutionPlan,
    executeStatement: (statement: ForGroupExecutionStatement, context: ForGroupExecutionExecutionContext) => ForGroupExecutionRunOutcome
  ) => ForGroupExecutionRunOutcome;
};

export type DocumentGeometryRuntime = {
  resolveLoopMember?:import("../scalars/expressionEvaluator").ScalarLoopMemberResolver;
  resolveLoopMemberRecord?:import("../scalars/declarationEvaluator").LoopMemberRecordResolver;
  resolveLoopMemberGeometry?:(target:Extract<ScalarExpressionResolvedGeometryTarget,{kind:"loopMemberGeometry"}>,ordinal:number|null)=>GeometryBuiltinTargetLookupResult|undefined;
  /** Exact generated identity of the currently executing lexical frame. */
  actualReads?: import("../scalars/actualReads").ActualReads;
  generatedReadAvailability?: import("./generatedReadAvailability").GeneratedReadAvailability;
  currentFrameElementIds?:()=>ReadonlyMap<ElementId,ElementId>;
  resolveIterationRecord?: (valueId: string) => ScalarProgramCollectionSnapshot | undefined;
  resolveIterationGeometryProperty?: (
    reference: Extract<TypedScalarExpression, { kind: "geometryProperty" }>, sourceOrder: number
  ) => ScalarEvaluation;
  geometryValueErrors?: readonly import("./evaluationTypes").GeometryValueEvaluationError[];
  serviceGeometryDemand?: GeometryMaterializationService;
  attemptedGeometryValueOccurrences?: ReadonlySet<GeometryValueOccurrenceKey>;
  lazyGeometryValueOccurrences?: ReadonlyMap<GeometryValueOccurrenceKey, GeometryValueProgramEntry>;
  computedGeometry: ReadonlyMap<ElementId, ComputedGeometry>;
  baseTransformationGeometry?: ReadonlyMap<ElementId, ComputedGeometry>;
  transformationStageGeometry?: ReadonlyMap<string, ComputedGeometry>;
  computedGeometryValues?: ReadonlyMap<GeometryValueOccurrenceKey, { value: ComputedGeometryValue }>;
  explicitNoneGeometryValues?: ReadonlyMap<GeometryValueOccurrenceKey, unknown>;
  geometryCarryValues?: ReadonlyMap<BindingId, GeometryBuiltinTargetLookupResult>;
  geometryCollectionNodesByValueId?: ReadonlyMap<string, GeometryInputCollectionNode>;
  elementsById: ReadonlyMap<ElementId, CadElement>;
  activities: ReadonlyMap<ElementId, EffectiveElementActivity>;
  resolveEffectiveStyle?: (elementId: ElementId) => EffectiveDrawingModifierRuntime | undefined;
  resolveStyleBinding?: (bindingId: BindingId) => ScalarEvaluation;
  generatedInputValues?: ReadonlyMap<string, ReadonlyMap<BindingId, ScalarEvaluation>>;
  forGroupGeneratedRows?: readonly import("./evaluationTypes").ForGroupGeneratedRow[];
  /** Expected total occurrences for a source/template drawable once the
   * enclosing statement-for expansion has been materialized. This lets bare
   * generated references reject an ambiguous future occurrence instead of
   * accidentally selecting the first row evaluated so far. */
  forGroupExpectedOccurrenceCountByTemplateId?: ReadonlyMap<ElementId, number>;
  /** Concrete generated Module owner -> template cardinality within that call. */
  scopedGeneratedExpectedCounts?:ScopedGeneratedExpectedCounts;
};

// The same reached immutable occurrence may be read through a property or
// a geometry argument. Neither lookup should force unrelated frame values.
const demandLazyGeometryValue = (
  geometry: DocumentGeometryRuntime, occurrence: GeometryValueOccurrence, sourceOrder: number
): void => {
  const key = geometryValueOccurrenceKey(occurrence);
  const lazy = geometry.lazyGeometryValueOccurrences?.get(key);
  if (lazy && !geometry.computedGeometryValues?.has(key) && !geometry.explicitNoneGeometryValues?.has(key) &&
      !geometry.attemptedGeometryValueOccurrences?.has(key) &&
      !geometry.geometryValueErrors?.some(error => geometryValueOccurrenceKey(error.occurrence) === key)) {
    throw new GeometryMaterializationDemand({kind: "geometryValue", occurrence, geometryType: lazy.declaredInterfaceType}, sourceOrder);
  }
};

const geometrySnapshotFor = (
  geometry: DocumentGeometryRuntime,
  elementId: ElementId,
  stagePath: readonly string[] | undefined
): ComputedGeometry | undefined => {
  geometry.actualReads?.stage(elementId, stagePath);
  if (!stagePath || stagePath.length === 0 || (stagePath.length === 1 && stagePath[0] === "final")) {
    return geometry.computedGeometry.get(elementId);
  }
  if (stagePath.length === 1 && stagePath[0] === "base") {
    return geometry.baseTransformationGeometry?.get(elementId);
  }
  return geometry.transformationStageGeometry?.get(transformationStageKey(elementId, undefined, stagePath));
};

type OccurrenceIndexResolver = (expression: TypedScalarExpression, sourceOrder: number) => ScalarEvaluation;
type OccurrenceIndexObserver = import("../scalars/scalarInspection").ScalarInspectionFrame["observe"];

const indexReaderForProperty = (reference: TypedScalarGeometryPropertyReferenceNode,
  evaluate: (expression: TypedScalarExpression, sourceOrder: number, observer?: OccurrenceIndexObserver) => ScalarEvaluation,
  observer?: OccurrenceIndexObserver): OccurrenceIndexResolver => {
  if (!observer) return evaluate;
  const target = reference.geometryCollectionPropertyArgument?.target;
  const borrowed = target?.kind === "geometryCollectionIndex" ? target.index
    : reference.forGroupOccurrenceTemplateElementId && !reference.forGroupInputBindingId
      ? reference.forGroupOccurrenceIndex : undefined;
  return borrowed
    ? (expression, order) => evaluate(expression, order, expression === borrowed ? observer : undefined)
    : evaluate;
};

/** Request-local observer for the output property's actual generated row.
 * It cannot select or substitute a row, and normal evaluation has no observer. */
export type SelectedGeneratedPropertyRead = {
  rosterRow:(row:import("./evaluationTypes").ForGroupGeneratedRow,ordinal:number|undefined)=>boolean;
  selected:(row:import("./evaluationTypes").ForGroupGeneratedRow,ordinal:number)=>boolean;
  published:(row:import("./evaluationTypes").ForGroupGeneratedRow,computed:ComputedGeometry,value:number)=>boolean;
};

const selectGeneratedOccurrenceRow = (
  geometry: DocumentGeometryRuntime,
  templateElementId: ElementId,
  index: TypedScalarExpression | null,
  sourceOrder: number,
  resolveIndex?: OccurrenceIndexResolver,
  read?:{targetSourceOrder:number;stagePath?:readonly string[]},
  observe?:SelectedGeneratedPropertyRead
): { row?: import("./evaluationTypes").ForGroupGeneratedRow; error?: Extract<ScalarEvaluation, { status: "error" }> } => {
  const roster = generatedOrdinalRoster(templateElementId,geometry.forGroupGeneratedRows??[],geometry.elementsById,geometry.currentFrameElementIds?.(),observe?.rosterRow);
  const error = (issueCode: Extract<ScalarEvaluation, { status: "error" }>["issueCode"]) =>
    ({ status: "error" as const, type: { kind: "number" as const }, issueCode });
  if(!roster)return {error:error("evaluation-collection-index-unavailable")};
  const {rows}=roster;
  const requiresDependencyProof=read!==undefined&&read.targetSourceOrder>=sourceOrder;
  if(requiresDependencyProof&&!geometry.generatedReadAvailability?.mayRead(templateElementId,read?.stagePath))
    return {error:error("evaluation-collection-index-unavailable")};
  const accept=(ordinal:number)=>{
    const row=rows[ordinal];
    return row&&(!requiresDependencyProof||geometry.generatedReadAvailability?.allowsRow(templateElementId,read?.stagePath,row,ordinal))?row:undefined;
  };
  if (!index) {
    if(observe)return {error:error("evaluation-collection-index-unavailable")};
    return { row: hasUniqueGeneratedOrdinal(roster,templateElementId,geometry.forGroupExpectedOccurrenceCountByTemplateId,geometry.scopedGeneratedExpectedCounts) ? accept(0) : undefined };
  }
  if (!resolveIndex) return { error: error("evaluation-collection-index-unavailable") };
  const evaluated = resolveIndex(index, sourceOrder);
  if (evaluated.status !== "ok") return { error: evaluated };
  if (evaluated.value.kind !== "number") return { error: error("evaluation-collection-index-invalid") };
  const ordinal = evaluated.value.value;
  if (!Number.isFinite(ordinal) || !Number.isInteger(ordinal) || ordinal < 0 || !rows[ordinal]) {
    return { error: error("evaluation-collection-index-invalid") };
  }
  const accepted=accept(ordinal);
  if(observe&&(!accepted||!observe.selected(accepted,ordinal)))return {error:error("evaluation-collection-index-unavailable")};
  return { row: accepted };
};

export const generatedOccurrenceRowFor = (...args: Parameters<typeof selectGeneratedOccurrenceRow>) =>
  selectGeneratedOccurrenceRow(...args).row;

type StylePaint = EffectiveDrawingModifierResolution["fill"]["value"];
type StylePaintResult = {
  ok: true;
  paint: StylePaint;
  name: string | null;
  winner: EffectiveDrawingModifierResolution["color"]["winner"];
} | { ok: false };

const stylePaintSlot = (property: string) =>
  property === "style.color" ? "color" : property === "style.fill" ? "fill" : undefined;

type StyleLookupContext = {
  geometry: DocumentGeometryRuntime;
  sourceOrder: number;
  resolveOccurrenceIndex?: OccurrenceIndexResolver;
  currentFrameElementIds?: ReadonlyMap<ElementId, ElementId>;
};

const resolveStyleReceiver = (
  {geometry, sourceOrder, resolveOccurrenceIndex, currentFrameElementIds}: StyleLookupContext,
  reference: TypedScalarGeometryPropertyReferenceNode
) => {
  const styleType = styleRuntimePropertyType(reference.property);
  if (!styleType || !reference.type || !scalarExpressionTypesEqual(reference.type, styleType) || reference.targetSourceOrder === null ||
      reference.collectionValueId !== undefined || reference.forGroupInputBindingId !== undefined ||
      reference.geometryValueOccurrence || reference.geometryValueBinderId || reference.geometryCarryBindingId ||
      reference.geometryCollectionPropertyArgument) return undefined;
  const templateId = reference.forGroupOccurrenceTemplateElementId;
  if (templateId && reference.elementId) return undefined;
  const elementId = templateId
    ? (reference.forGroupOccurrenceIndex == null ? currentFrameElementIds?.get(templateId) : undefined) ??
      generatedOccurrenceRowFor(geometry, templateId, reference.forGroupOccurrenceIndex ?? null,
        sourceOrder, resolveOccurrenceIndex)?.generatedElementId
    : reference.elementId;
  if (!elementId || geometry.activities.get(elementId)?.activity === "disabled" ||
      !geometrySnapshotFor(geometry, elementId, reference.stagePath)) return undefined;
  const runtime = geometry.resolveEffectiveStyle?.(templateId ?? elementId);
  return runtime && runtime.activity.activity !== "disabled" ? {elementId, runtime} : undefined;
};

/** A paint cell returns value and supplier together, by following the exact
 * compiler-owned winning read once. Readiness is owned by the typed graph. */
export const resolveDependentStylePaint = (
  context: StyleLookupContext, ownerId: ElementId, runtime: EffectiveDrawingModifierRuntime,
  key: "color" | "fill", stack: ReadonlySet<string> = new Set()
): StylePaintResult => {
  const initial = runtime.paintReads[key];
  const base = (): StylePaintResult => {
    const paint = runtime.resolution[key].value;
    return {ok: true, paint, name: paint && paint.kind !== "none" ? runtime.scalarSources[key]?.name ?? null : null,
      winner: key === "color" ? runtime.colorBaseWinner : runtime.resolution.fill.winner};
  };
  if (!initial) return base();
  const visit = JSON.stringify([ownerId, key]);
  if (stack.has(visit)) return {ok: false};
  let cell = initial;
  let winner = runtime.resolution[key].winner;
  const preceding = key === "color" ? runtime.previousColorPaints : undefined;
  for (let index = 0;; index++) {
    if (cell.read.kind === "geometryProperty") {
      const receiver = resolveStyleReceiver(context, cell.read);
      const sourceKey = stylePaintSlot(cell.read.property);
      if (!receiver || !sourceKey) return {ok: false};
      const source = resolveDependentStylePaint(context, receiver.elementId, receiver.runtime, sourceKey, new Set(stack).add(visit));
      if (!source.ok) return source;
      if (source.paint && source.paint.kind !== "none") return {...source, winner};
      if (cell.fallback) return {ok: true, paint: cell.fallback, name: null, winner};
      return key === "fill" ? {ok: true, paint: {kind: "none"}, name: null, winner} : {ok: false};
    }

    if (cell.fallback || !context.geometry.resolveStyleBinding) return {ok: false};
    const scalar = evaluateTypedExpression(cell.read, {lookupBinding: context.geometry.resolveStyleBinding});
    if (scalar.status !== "ok") return {ok: false};
    if (scalar.value.kind !== "none") {
      if (scalar.value.kind !== "string" || !/^#[0-9a-fA-F]{6}$/.test(scalar.value.value)) return {ok: false};
      return {ok: true, paint: {kind: "fixed", hex: scalar.value.value.toLowerCase()},
        name: cell.scalarSourceName ?? null, winner};
    }
    if (key === "fill") return {ok: true, paint: {kind: "none"}, name: null, winner};
    const previous = preceding?.[index];
    if (!previous) return base();
    ({cell, winner} = previous);
  }
};

export const resolveDocumentGeometryProperty = (
  geometry: DocumentGeometryRuntime,
  reference: TypedScalarGeometryPropertyReferenceNode,
  sourceOrder: number,
  resolveCollectionLength?: (collectionValueId: string, sourceOrder: number) => number | undefined,
  resolveOccurrenceIndex?: OccurrenceIndexResolver,
  currentFrameElementIds?: ReadonlyMap<ElementId, ElementId>,
  resolveGeometryCollectionEndpoint?: (
    target: Extract<ScalarExpressionResolvedGeometryTarget, { kind: "geometryCollectionIndex" }>,
    index: number,
    sourceOrder: number
  ) => GeometryCollectionEndpointLookupResult,
  mode:"ordered-read"|"verified-publication"="ordered-read",
  observeGenerated?:SelectedGeneratedPropertyRead
 ): ScalarEvaluation => {
  currentFrameElementIds ??= geometry.currentFrameElementIds?.();
  if(reference.elementId&&currentFrameElementIds?.has(reference.elementId))reference={...reference,elementId:currentFrameElementIds.get(reference.elementId)!};
  if (reference.elementId) geometry.actualReads?.read(`element:${reference.elementId}`);
  if (reference.geometryValueBinderId !== undefined && geometry.resolveIterationGeometryProperty) {
    return geometry.resolveIterationGeometryProperty(reference, sourceOrder);
  }
  if (reference.type === null) {
    return { status: "error", type: { kind: "number" }, issueCode: "evaluation-static-type-null" };
  }
  const styleType = styleRuntimePropertyType(reference.property);
  if (styleType) {
    const unavailable = (): ScalarEvaluation => ({
      status: "error", type: styleType, issueCode: "evaluation-geometry-property-unavailable"
    });
    const context = {geometry, sourceOrder, resolveOccurrenceIndex, currentFrameElementIds};
    const receiver = resolveStyleReceiver(context, reference);
    if (!receiver) return unavailable();
    const {elementId, runtime} = receiver;
    const style = runtime.resolution;
    const originProperty = styleOriginValueSelector(reference.property);
    const paintKey = stylePaintSlot(originProperty ?? reference.property);
    if (paintKey) {
      const resolved = resolveDependentStylePaint(context, elementId, runtime, paintKey);
      if (!resolved.ok) return unavailable();
      if (originProperty) return { status: "ok", type: styleType, value: resolved.name === null
        ? { kind: "none" } : { kind: "string", value: resolved.name } };
      const paint = resolved.paint;
      return { status: "ok", type: styleType, value: paint === null || paint.kind === "none"
        ? { kind: "none" } : { kind: "string", value: paint.kind === "fixed" ? paint.hex : paint.role } };
    }
    if (originProperty) {
      const key = originProperty === "style.width" ? "widthPx" :
        originProperty === "style.fillOpacity" ? "fillOpacity" : undefined;
      const origin = key ? runtime.scalarSources[key] : undefined;
      return {status: "ok", type: styleType, value: origin
        ? {kind: "string", value: origin.name} : {kind: "none"}};
    }
    switch (reference.property) {
      case "style.width": return { status: "ok", type: styleType, value: { kind: "number", value: style.widthPx.value } };
      case "style.fillOpacity": return { status: "ok", type: styleType, value: { kind: "number", value: style.fillOpacity.value } };
      case "style.lineType":
        return styleType.kind === "choice"
          ? { status: "ok", type: styleType, value: { kind: "choice", value: style.lineType.value, options: styleType.options } }
          : unavailable();
      default: return unavailable();
    }
  }
  if (reference.type.kind !== "number" && reference.type.kind !== "choice") {
    return { status: "error", type: reference.type, issueCode: "evaluation-geometry-property-unavailable" };
  }
  if (reference.forGroupInputBindingId !== undefined) {
    const target = indexedConstructionInputTarget(reference);
    if (!target) return { status: "error", type: reference.type, issueCode: "evaluation-collection-index-unavailable" };
    const { templateId, index, bindingId } = target;
    const { row, error } = selectGeneratedOccurrenceRow(
      geometry, templateId, index, sourceOrder, resolveOccurrenceIndex
    );
    if (error) return error;
    const result = row && geometry.generatedInputValues?.get(JSON.stringify([row.forGroupId, row.iterationIndex]))
      ?.get(bindingId);
    return result || { status: "error", type: reference.type, issueCode: "evaluation-collection-index-unavailable", bindingId };
  }
  const collectionPropertyArgument = reference.geometryCollectionPropertyArgument;
  if (collectionPropertyArgument) {
    const target = collectionPropertyArgument.target;
    if (target?.kind !== "geometryCollectionIndex" || !target.index) {
      return { status: "error", type: reference.type, issueCode: "evaluation-collection-index-unavailable" };
    }
    const indexResult = resolveOccurrenceIndex?.(target.index, sourceOrder);
    if (!indexResult) return { status: "error", type: reference.type, issueCode: "evaluation-collection-index-unavailable" };
    if (indexResult.status === "error") return { ...indexResult, type: reference.type };
    if (indexResult.value.kind !== "number") {
      return { status: "error", type: reference.type, issueCode: "evaluation-runtime-value-type-mismatch" };
    }
    const index = indexResult.value.value;
    if (!Number.isFinite(index) || !Number.isInteger(index) || index < 0) {
      return { status: "error", type: reference.type, issueCode: "evaluation-collection-index-invalid" };
    }
    const selected = resolveGeometryCollectionEndpoint?.(target, index, sourceOrder);
    if (!selected) return { status: "error", type: reference.type, issueCode: "evaluation-collection-index-unavailable" };
    if (selected.kind === "error") return { status: "error", type: reference.type, issueCode: selected.issueCode };
    const selectedGeometry = selected.kind === "value"
      ? selected.geometry
      : resolveDocumentGeometryTarget(geometry, selected.target, sourceOrder, resolveOccurrenceIndex,mode);
    if (!selectedGeometry || selectedGeometry.kind === "unavailable") {
      return { status: "error", type: reference.type, issueCode: "evaluation-geometry-property-unavailable" };
    }
    if (reference.type.kind !== "number") {
      return { status: "error", type: reference.type, issueCode: "evaluation-geometry-property-unavailable" };
    }
    const point = reference.geometryCollectionPointKey
      ? resolveDerivedPoint(selectedGeometry as ComputedGeometry, reference.geometryCollectionPointKey, new Map(geometry.elementsById))
      : undefined;
    const value = point && (reference.property === "x" || reference.property === "y")
      ? point[reference.property]
      : computedReferencePathValue(selectedGeometry as never, reference.property);
    return typeof value === "number"
      ? { status: "ok", type: reference.type, value: { kind: "number", value } }
      : { status: "error", type: reference.type, issueCode: "evaluation-geometry-property-unavailable" };
  }
  if (reference.geometryCarryBindingId) {
    geometry.actualReads?.read(`binding:${reference.geometryCarryBindingId}`);
    const target = geometry.geometryCarryValues?.get(reference.geometryCarryBindingId);
    if (!target || target.kind === "unavailable") {
      return { status: "error", type: reference.type, issueCode: "evaluation-geometry-property-unavailable" };
    }
    if (reference.type.kind !== "number") {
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
  }
  if (reference.collectionValueId) {
    const length = resolveCollectionLength?.(reference.collectionValueId, sourceOrder);
    return typeof length === "number"
      ? { status: "ok", type: reference.type, value: { kind: "number", value: length } }
      : { status: "error", type: reference.type, issueCode: "evaluation-geometry-property-unavailable" };
  }
  if (reference.forGroupOccurrenceTemplateElementId) {
    const currentId = reference.forGroupOccurrenceIndex == null
      ? currentFrameElementIds?.get(reference.forGroupOccurrenceTemplateElementId) : undefined;
    const row = currentId ? { generatedElementId: currentId } : generatedOccurrenceRowFor(
      geometry,
      reference.forGroupOccurrenceTemplateElementId,
      reference.forGroupOccurrenceIndex ?? null,
      sourceOrder,
      resolveOccurrenceIndex,
      mode==="verified-publication"||reference.targetSourceOrder===null?undefined:{targetSourceOrder:reference.targetSourceOrder,stagePath:reference.stagePath}, observeGenerated
    );
    if (!row || observeGenerated&&currentId!==undefined) return { status: "error", type: reference.type, issueCode: "evaluation-geometry-property-unavailable" };
    geometry.actualReads?.read(`element:${row.generatedElementId}`);
    const computed = geometrySnapshotFor(geometry, row.generatedElementId, reference.stagePath);
    if (!computed) return { status: "error", type: reference.type, issueCode: "evaluation-geometry-property-unavailable" };
    if (reference.type.kind === "number") {
      const point = reference.forGroupOccurrencePointKey
        ? resolveDerivedPoint(computed, reference.forGroupOccurrencePointKey,
            observeGenerated && geometry.elementsById instanceof Map ? geometry.elementsById : new Map(geometry.elementsById))
        : undefined;
      const value = point && (reference.property === "x" || reference.property === "y")
        ? point[reference.property]
        : observeGenerated && reference.forGroupOccurrencePointKey !== undefined
          ? undefined : computedReferencePathValue(computed, reference.property);
      return typeof value === "number" && (!observeGenerated || "templateElementId" in row && Number.isFinite(value) && observeGenerated.published(row,computed,value))
        ? { status: "ok", type: reference.type, value: { kind: "number", value } }
        : { status: "error", type: reference.type, issueCode: "evaluation-geometry-property-unavailable" };
    }
    const element = geometry.elementsById.get(row.generatedElementId);
    const value = element ? getParameterValue(element, reference.property) : undefined;
    return typeof value === "string" && reference.type.options.includes(value)
      ? { status: "ok", type: reference.type, value: { kind: "choice", value, options: reference.type.options } }
      : { status: "error", type: reference.type, issueCode: "evaluation-geometry-property-unavailable" };
  }
  if (reference.geometryValueOccurrence) {
    geometry.actualReads?.read(`geometry-value:${geometryValueOccurrenceKey(reference.geometryValueOccurrence)}`);
    const entry = geometry.computedGeometryValues?.get(geometryValueOccurrenceKey(reference.geometryValueOccurrence));
    if (!entry) {
      if (mode === "ordered-read") demandLazyGeometryValue(geometry, reference.geometryValueOccurrence, sourceOrder);
      return { status: "error", type: reference.type, issueCode: "evaluation-geometry-property-unavailable" };
    }
    if (reference.type.kind === "number") {
      const value = (() => {
        if (entry.value.kind === "point") return reference.property === "x" ? entry.value.x : reference.property === "y" ? entry.value.y : undefined;
        if (reference.property === "length") return entry.value.length;
        const start = entry.value.kind === "bezierCurve" ? entry.value.segments[0]?.start : entry.value.start;
        const end = entry.value.kind === "bezierCurve" ? entry.value.segments.at(-1)?.end : entry.value.end;
        if (reference.geometryValuePointKey === "start" && reference.property === "x") return start?.x;
        if (reference.geometryValuePointKey === "start" && reference.property === "y") return start?.y;
        if (reference.geometryValuePointKey === "end" && reference.property === "x") return end?.x;
        if (reference.geometryValuePointKey === "end" && reference.property === "y") return end?.y;
        if (reference.property === "start.x" || reference.property === "startPoint.x") return start?.x;
        if (reference.property === "start.y" || reference.property === "startPoint.y") return start?.y;
        if (reference.property === "end.x" || reference.property === "endPoint.x") return end?.x;
        if (reference.property === "end.y" || reference.property === "endPoint.y") return end?.y;
        return computedReferencePathValue(entry.value as never, reference.property);
      })();
      return typeof value === "number"
        ? { status: "ok", type: reference.type, value: { kind: "number", value } }
        : { status: "error", type: reference.type, issueCode: "evaluation-geometry-property-unavailable" };
    }
    return { status: "error", type: reference.type, issueCode: "evaluation-geometry-property-unavailable" };
  }
  if (!reference.elementId || reference.targetSourceOrder === null) {
    return { status: "error", type: reference.type, issueCode: "evaluation-geometry-property-unavailable" };
  }
  if (reference.type.kind === "number") {
    const value = computedReferencePathValue(geometrySnapshotFor(geometry, reference.elementId, reference.stagePath), reference.property);
    return typeof value === "number"
      ? { status: "ok", type: reference.type, value: { kind: "number", value } }
      : { status: "error", type: reference.type, issueCode: "evaluation-geometry-property-unavailable" };
  }
  const selectedGeometry = geometrySnapshotFor(geometry, reference.elementId, reference.stagePath);
  if (!selectedGeometry) {
    return { status: "error", type: reference.type, issueCode: "evaluation-geometry-property-unavailable" };
  }
  if (geometry.activities.get(reference.elementId)?.activity === "disabled") {
    return { status: "error", type: reference.type, issueCode: "evaluation-geometry-property-unavailable" };
  }

  const targetElement = geometry.elementsById.get(reference.elementId);
  if (!targetElement) {
    return { status: "error", type: reference.type, issueCode: "evaluation-geometry-property-unavailable" };
  }
  let value = getParameterValue(targetElement, reference.property);
  if (targetElement.type === "arcLine" && reference.property === "direction") {
    const computed = selectedGeometry;
    if (!computed || computed.kind !== "arcLine") {
      return { status: "error", type: reference.type, issueCode: "evaluation-geometry-property-unavailable" };
    }
    if (computed.sweepAngleDeg > 0) value = "counterclockwise";
    else if (computed.sweepAngleDeg < 0) value = "clockwise";
    else value = getParameterValue(targetElement, reference.property) ?? "counterclockwise";
  }
  return typeof value === "string" && reference.type.options.includes(value)
    ? { status: "ok", type: reference.type, value: { kind: "choice", value, options: reference.type.options } }
    : { status: "error", type: reference.type, issueCode: "evaluation-geometry-property-unavailable" };
};

export type GeometryCollectionMatchBindings = ReadonlyMap<BindingId, ScalarEvaluation>;
type SelectedCollectionTarget = Exclude<GeometryInputTarget, {kind:"collectionIndex" | "collectionValue"}> & {
  /** Evaluator-only selected lexical frame; never accepted as authored input. */
  selectedMatchBindings?: GeometryCollectionMatchBindings;
};
export const geometryCollectionMatchSelection = (
  node: Extract<GeometryInputCollectionNode, {kind:"match"}>, evaluation: ScalarEvaluation
) => {
  if (evaluation.status !== "ok") return undefined;
  const label = evaluation.type.kind === "optional" ? evaluation.value.kind === "none" ? "none" : "some"
    : evaluation.value.kind === "choice" ? evaluation.value.value : undefined;
  const arm = node.arms.find(candidate => candidate.label === label);
  if (!arm) return undefined;
  const bindings = new Map<BindingId, ScalarEvaluation>();
  if (arm.binderId) {
    if (evaluation.type.kind !== "optional" || evaluation.value.kind === "none") return undefined;
    const type = scalarTypeOfDslValueType(evaluation.type.valueType);
    if (!type) return undefined;
    bindings.set(arm.binderId,{status:"ok",type,value:evaluation.value});
  }
  return { arm, bindings };
};
export const withGeometryCollectionMatchBindings = (
  lookupBinding: ScalarEvaluationEnvironment["lookupBinding"],
  bindings: GeometryCollectionMatchBindings | undefined
): ScalarEvaluationEnvironment["lookupBinding"] => bindings?.size ? id => bindings.get(id) ?? lookupBinding(id) : lookupBinding;
export const selectedGeometryCollectionBindings = (target: GeometryInputTarget): GeometryCollectionMatchBindings | undefined =>
  "selectedMatchBindings" in target ? (target as SelectedCollectionTarget).selectedMatchBindings : undefined;
const collectionMatchEnvironmentFor = (
  environmentFor: (order:number)=>ScalarEvaluationEnvironment, bindings: GeometryCollectionMatchBindings
) => (order:number) => {
  const environment=environmentFor(order);
  const combine=(inner?:GeometryCollectionMatchBindings)=>inner?.size?new Map([...bindings,...inner]):bindings;
  return {...environment,lookupBinding:withGeometryCollectionMatchBindings(environment.lookupBinding,bindings),
    ...(environment.lookupCollectionIndex?{lookupCollectionIndex:(id:string,index:number,type:ScalarExpressionType,length:number|null,order:number,inner?:GeometryCollectionMatchBindings)=>environment.lookupCollectionIndex!(id,index,type,length,order,combine(inner))}:{}),
    ...(environment.lookupCollectionLength?{lookupCollectionLength:(id:string,inner?:GeometryCollectionMatchBindings)=>environment.lookupCollectionLength!(id,combine(inner))}:{}),
    ...(environment.lookupCollectionLengthEvaluation?{lookupCollectionLengthEvaluation:(id:string,inner?:GeometryCollectionMatchBindings)=>environment.lookupCollectionLengthEvaluation!(id,combine(inner))}:{})
  };
};
const attachSelectedMatchBindings = (
  target: SelectedCollectionTarget | undefined, bindings: GeometryCollectionMatchBindings
): SelectedCollectionTarget | undefined => target && bindings.size
  ? {...target,selectedMatchBindings:new Map([...bindings,...target.selectedMatchBindings??[]])}
  : target;

export const geometryCollectionLengthForNode = (
  node: GeometryInputCollectionNode,
  environmentFor: (sourceOrder: number) => ScalarEvaluationEnvironment,
  resolveSourceCollectionNode?: (valueId: string) => GeometryInputCollectionNode | undefined,
  seen: ReadonlySet<string> = new Set(),
  onRangeSourceError?: (issueCode: string) => void
): number | undefined => {
  if (node.kind === "capturedMatch") return geometryCollectionLengthForNode(node.branch,collectionMatchEnvironmentFor(environmentFor,new Map(node.bindings)),resolveSourceCollectionNode,seen,onRangeSourceError);
  if (node.kind === "none") return undefined;
  if (node.kind === "leaf") return node.targets.length;
  if (node.kind === "carryReference") {
    if (seen.has(node.collectionValueId)) return undefined;
    const sourceNode = resolveSourceCollectionNode?.(node.collectionValueId);
    return sourceNode
      ? geometryCollectionLengthForNode(
          sourceNode,
          environmentFor,
          resolveSourceCollectionNode,
          new Set([...seen, node.collectionValueId]), onRangeSourceError
        )
      : undefined;
  }
  if (node.kind === "geometryValueMap") {
    if (node.source.kind === "scalar") {
      if (node.source.capturedMembers) return node.source.capturedMembers.length;
      const environment = environmentFor(node.executionPosition);
      const resolved = environment.lookupCollectionLengthEvaluation?.(node.source.valueId) ??
        environment.lookupCollectionLength?.(node.source.valueId);
      if (typeof resolved === "number") return resolved;
      if (resolved?.status === "error") onRangeSourceError?.(resolved.issueCode);
      return undefined;
    }
    if (node.source.kind === "node") {
      return geometryCollectionLengthForNode(node.source.node, environmentFor, resolveSourceCollectionNode, seen, onRangeSourceError);
    }
    if (seen.has(node.source.valueId)) return undefined;
    const sourceNode = resolveSourceCollectionNode?.(node.source.valueId);
    return sourceNode
      ? geometryCollectionLengthForNode(
          sourceNode,
          environmentFor,
          resolveSourceCollectionNode,
          new Set([...seen, node.source.valueId]), onRangeSourceError
        )
      : undefined;
  }
  if (node.kind === "if") {
    const condition = evaluateTypedExpression(node.condition, environmentFor(node.sourceOrder));
    if (condition.status !== "ok" || condition.value.kind !== "boolean") return undefined;
    return geometryCollectionLengthForNode(condition.value.value ? node.thenBranch : node.elseBranch, environmentFor, resolveSourceCollectionNode, seen, onRangeSourceError);
  }
  if (node.kind === "coalesce") {
    let issue: string | undefined;
    const left = geometryCollectionLengthForNode(node.leftBranch, environmentFor, resolveSourceCollectionNode, seen,
      code => { issue = code; });
    if (issue !== undefined) {
      onRangeSourceError?.(issue);
      return undefined;
    }
    return left ?? geometryCollectionLengthForNode(node.rightBranch, environmentFor, resolveSourceCollectionNode, seen, onRangeSourceError);
  }
  const selected = geometryCollectionMatchSelection(node,evaluateTypedExpression(node.scrutinee, environmentFor(node.sourceOrder)));
  return selected ? geometryCollectionLengthForNode(selected.arm.value, collectionMatchEnvironmentFor(environmentFor,selected.bindings), resolveSourceCollectionNode, seen, onRangeSourceError) : undefined;
};

type GeometryCollectionNodeRuntime = {
  onRangeSourceError?: (issueCode: string) => void;
  resolveSourceCollectionNode?: (valueId: string) => GeometryInputCollectionNode | undefined;
  materializeGeometryValueMap?: (
    target: Extract<GeometryInputTarget, { kind: "geometryValueMap" }>
  ) => Exclude<GeometryInputTarget, { kind: "collectionIndex" | "collectionValue" | "geometryValueMap" }> | undefined;
};

export const resolveGeometryCollectionMemberForNode = (
  node: GeometryInputCollectionNode,
  index: number,
  environmentFor: (sourceOrder: number) => ScalarEvaluationEnvironment,
  runtime?: GeometryCollectionNodeRuntime,
  seen: ReadonlySet<string> = new Set()
): SelectedCollectionTarget | undefined => {
  if (node.kind === "capturedMatch") {
    const bindings=new Map(node.bindings);
    return attachSelectedMatchBindings(resolveGeometryCollectionMemberForNode(node.branch,index,collectionMatchEnvironmentFor(environmentFor,bindings),runtime,seen),bindings);
  }
  if (node.kind === "none") return undefined;
  if (node.kind === "leaf") {
    return node.targets[index];
  }
  if (node.kind === "carryReference") {
    if (seen.has(node.collectionValueId)) return undefined;
    const sourceNode = runtime?.resolveSourceCollectionNode?.(node.collectionValueId);
    return sourceNode
      ? resolveGeometryCollectionMemberForNode(
          sourceNode,
          index,
          environmentFor,
          runtime,
          new Set([...seen, node.collectionValueId])
        )
      : undefined;
  }
  if (node.kind === "geometryValueMap") {
    const scalarSource = node.source.kind === "scalar" ? node.source : undefined;
    if (scalarSource) {
      if (!Number.isSafeInteger(index) || index < 0) return undefined;
      const member = scalarSource.capturedMembers
        ? scalarSource.capturedMembers[index]
        : (() => {
          const result = environmentFor(node.executionPosition).lookupCollectionIndex?.(
            scalarSource.valueId, index, { kind: "number" }, null, node.executionPosition
          );
          if (result?.status === "error") runtime?.onRangeSourceError?.(result.issueCode);
          return result?.status === "ok" && result.value.kind === "number" ? result.value.value : undefined;
        })();
      if (member === undefined || !Number.isFinite(member)) return undefined;
      return {
        kind: "geometryValueMap", binderId: node.binderId,
        occurrence: { sourceStatementId: node.sourceStatementId, instancePath: node.instancePath, mappedMemberIndex: index,
          ...(node.runtimeGeneration === undefined ? {} : { runtimeGeneration: node.runtimeGeneration }) },
        geometryType: node.geometryType, source: { kind: "rangeNumber", value: member },
        program: node.program, executionPosition: node.executionPosition, declaredInterfaceType: node.declaredInterfaceType
      };
    }
    const sourceNode = node.source.kind === "node"
      ? node.source.node
      : seen.has(node.source.valueId)
        ? undefined
        : runtime?.resolveSourceCollectionNode?.(node.source.valueId);
    if (!sourceNode) return undefined;
    const sourceSeen = node.source.kind === "node"
      ? seen
      : new Set([...seen, node.source.valueId]);
    let source = resolveGeometryCollectionMemberForNode(sourceNode, index, environmentFor, runtime, sourceSeen);
    if (!source) return undefined;
    if (source.kind === "geometryValueMap") {
      source = runtime?.materializeGeometryValueMap?.(source);
      if (!source) return undefined;
    }
    return {
      kind: "geometryValueMap",
      occurrence: {
        sourceStatementId: node.sourceStatementId,
        instancePath: node.instancePath,
        mappedMemberIndex: index,
        ...(node.runtimeGeneration === undefined ? {} : { runtimeGeneration: node.runtimeGeneration })
      },
      binderId: node.binderId,
      geometryType: node.geometryType,
      source: source as Exclude<GeometryInputTarget, { kind: "collectionIndex" | "geometryValueMap" }>,
      ...(source.selectedMatchBindings ? {selectedMatchBindings:source.selectedMatchBindings} : {}),
      program: node.program,
      executionPosition: node.executionPosition,
      declaredInterfaceType: node.declaredInterfaceType
    };
  }
  if (node.kind === "if") {
    const condition = evaluateTypedExpression(node.condition, environmentFor(node.sourceOrder));
    if (condition.status !== "ok" || condition.value.kind !== "boolean") return undefined;
    return resolveGeometryCollectionMemberForNode(condition.value.value ? node.thenBranch : node.elseBranch, index, environmentFor, runtime, seen);
  }
  if (node.kind === "coalesce") {
    let issue: string | undefined;
    const left = resolveGeometryCollectionMemberForNode(node.leftBranch, index, environmentFor, {
      ...runtime, onRangeSourceError: code => { issue = code; }
    }, seen);
    if (issue !== undefined) {
      runtime?.onRangeSourceError?.(issue);
      return undefined;
    }
    if (left) return left;
    const leftLength = geometryCollectionLengthForNode(node.leftBranch, environmentFor,
      runtime?.resolveSourceCollectionNode, seen, code => { issue = code; });
    if (issue !== undefined) runtime?.onRangeSourceError?.(issue);
    if (issue !== undefined || leftLength !== undefined) return undefined;
    return resolveGeometryCollectionMemberForNode(node.rightBranch, index, environmentFor, runtime, seen);
  }
  const selected = geometryCollectionMatchSelection(node,evaluateTypedExpression(node.scrutinee, environmentFor(node.sourceOrder)));
  return selected ? attachSelectedMatchBindings(resolveGeometryCollectionMemberForNode(
    selected.arm.value,index,collectionMatchEnvironmentFor(environmentFor,selected.bindings),runtime,seen),selected.bindings) : undefined;
};

const resolveDocumentGeometryCollectionEndpoint = (
  geometry: DocumentGeometryRuntime,
  target: Extract<ScalarExpressionResolvedGeometryTarget, { kind: "geometryCollectionIndex" }>,
  index: number,
  environmentFor: (sourceOrder: number) => ScalarEvaluationEnvironment,
  sourceOrder: number
): GeometryCollectionEndpointLookupResult => {
  geometry.actualReads?.read(`binding:${target.collectionValueId}`);
  const node = geometry.geometryCollectionNodesByValueId?.get(target.collectionValueId);
  if (!node) return { kind: "error", issueCode: "evaluation-collection-index-unavailable" };
  let rangeSourceIssue: string | undefined;
  const collectionRuntime: GeometryCollectionNodeRuntime = {
    onRangeSourceError: issueCode => { rangeSourceIssue = issueCode; },
    resolveSourceCollectionNode: (valueId) => geometry.geometryCollectionNodesByValueId?.get(valueId),
    materializeGeometryValueMap: (mapped) => {
      const key = geometryValueOccurrenceKey(mapped.occurrence);
      if (!geometry.computedGeometryValues?.has(key) && !geometry.attemptedGeometryValueOccurrences?.has(key) &&
          !geometry.geometryValueErrors?.some(error => geometryValueOccurrenceKey(error.occurrence) === key)) {
        throw new GeometryMaterializationDemand(mapped, sourceOrder, withGeometryCollectionMatchBindings(environmentFor(sourceOrder).lookupBinding,selectedGeometryCollectionBindings(mapped)));
      }
      return {
        kind: "geometryValue", occurrence: mapped.occurrence, geometryType: mapped.geometryType,
        ...(mapped.pointKey ? { pointKey: mapped.pointKey } : {}),
        ...(mapped.stagePath ? { stagePath: mapped.stagePath } : {})
      };
    }
  };
  const length = geometryCollectionLengthForNode(
    node,
    environmentFor,
    collectionRuntime.resolveSourceCollectionNode
  );
  if (typeof length === "number" && index >= length) return { kind: "error", issueCode: "evaluation-collection-index-invalid" };
  const selected = resolveGeometryCollectionMemberForNode(node, index, environmentFor, collectionRuntime);
  const member = selected?.kind === "geometryValueMap" ? collectionRuntime.materializeGeometryValueMap!(selected) : selected;
  if (!member) return { kind: "error", issueCode: rangeSourceIssue ?? "evaluation-collection-index-unavailable" };
  if (member.kind === "capturedUnavailable") return { kind: "error", issueCode: member.issueCode };
  if (member.kind === "geometryValue") {
    const key = geometryValueOccurrenceKey(member.occurrence);
    if (geometry.lazyGeometryValueOccurrences?.has(key) &&
        !geometry.computedGeometryValues?.has(key) &&
        !geometry.attemptedGeometryValueOccurrences?.has(key) &&
        !geometry.geometryValueErrors?.some(error => geometryValueOccurrenceKey(error.occurrence) === key)) {
      throw new GeometryMaterializationDemand(member, sourceOrder, withGeometryCollectionMatchBindings(environmentFor(sourceOrder).lookupBinding,selectedGeometryCollectionBindings(member)));
    }
  }
  if (member.kind === "coordinate") {
    return target.geometryType === "point" && typeof member.anchor.x === "number" && typeof member.anchor.y === "number"
      ? { kind:"value", geometry:{ kind:"point", x:member.anchor.x, y:member.anchor.y } }
      : { kind:"error", issueCode:"evaluation-collection-index-unavailable" };
  }
  const stagePath = target.stagePath ?? member.stagePath;
  const pointKey = member.pointKey;
  let resolvedTarget: ScalarExpressionResolvedGeometryTarget;
  switch (member.kind) {
    case "geometryCarry":
      resolvedTarget = {
        kind: "geometryCarry",
        bindingId: member.bindingId,
        statementId: member.bindingId,
        statementIndex: target.targetSourceOrder,
        geometryType: target.geometryType,
        ...(pointKey ? { pointKey } : {}),
        ...(stagePath ? { stagePath } : {})
      };
      break;
    case "forGroupOccurrence":
      resolvedTarget = {
          kind: "forGroupOccurrence",
          templateElementId: member.templateElementId,
          statementId: member.templateElementId,
          statementIndex: target.targetSourceOrder,
          targetSourceOrder: member.targetSourceOrder,
          index: member.index,
          geometryType: target.geometryType,
          ...(pointKey ? { pointKey } : {}),
          ...(stagePath ? { stagePath } : {})
        };
      break;
    case "geometryValue":
      resolvedTarget = {
            kind: "geometryValue",
            occurrence: member.occurrence,
            statementId: member.occurrence.sourceStatementId,
            statementIndex: target.targetSourceOrder,
            geometryType: target.geometryType,
            ...(pointKey ? { pointKey } : {}),
            ...(stagePath ? { stagePath } : {})
          };
      break;
    case "drawable":
      resolvedTarget = {
              statementId: member.elementId,
              statementIndex: target.targetSourceOrder,
              geometryType: target.geometryType,
              ...(pointKey ? { pointKey } : {}),
              ...(stagePath ? { stagePath } : {})
            };
      break;
    default:
      return { kind: "error", issueCode: "evaluation-collection-index-unavailable" };
  }
  return { kind: "resolved", target: resolvedTarget };
};

export const resolveDocumentGeometryTarget = (
  geometry: DocumentGeometryRuntime,
  target: ScalarExpressionResolvedGeometryTarget,
  sourceOrder: number,
  resolveOccurrenceIndex?: OccurrenceIndexResolver,
  mode:"ordered-read"|"immutable-carry-snapshot"|"verified-publication"="ordered-read"
): GeometryBuiltinTargetLookupResult | undefined => {
  // Collection readers require the selected-member owner (the typed
  // builtin wrapper or the current immutable carry frame). Its value ID
  // is not a drawable identity and cannot enter the generic fallback.
  if (target.kind === "geometryCollectionIndex") return undefined;
  if(target.kind==="loopMemberGeometry"){
    if(!target.runtime||!geometry.resolveLoopMemberGeometry)return undefined;
    const ordinal=target.index?resolveOccurrenceIndex?.(target.index,sourceOrder):undefined;
    if(target.index&&(!ordinal||ordinal.status!=="ok"||ordinal.value.kind!=="number"||!Number.isSafeInteger(ordinal.value.value)||ordinal.value.value<0))return undefined;
    return geometry.resolveLoopMemberGeometry(target,ordinal?.status==="ok"&&ordinal.value.kind==="number"?ordinal.value.value:null);
  }
  if (target.kind === "geometryCarry") {
    geometry.actualReads?.read(`binding:${target.bindingId}`);
    const carried = geometry.geometryCarryValues?.get(target.bindingId);
    if (target.pointKey === undefined || !carried || carried.kind === "unavailable") return carried;
    return resolveDerivedPoint(carried, target.pointKey, new Map(geometry.elementsById)) ?? undefined;
  }
  if (target.kind === "geometryValue") {
    const key = geometryValueOccurrenceKey(target.occurrence);
    geometry.actualReads?.read(`geometry-value:${key}`);
    const entry = geometry.computedGeometryValues?.get(key);
    if (!entry) {
      if (mode !== "verified-publication") demandLazyGeometryValue(geometry, target.occurrence, sourceOrder);
      // Only explicit absence is a successful optional read. Ordinary builtin
      // lookup retains its unavailable diagnostic for not-yet-evaluated values.
      return geometry.explicitNoneGeometryValues && !geometry.explicitNoneGeometryValues.has(key)
        ? { kind: "unavailable", reason: "uncomputed" } : undefined;
    }
    if (!target.pointKey) return entry.value;
    const point = geometryValuePoint(entry.value, target.pointKey);
    return point ? { kind:"point", x:point.x, y:point.y } : undefined;
  }
  if (target.kind === "forGroupOccurrence") {
    // Immutable carry captures a materialized snapshot at its scheduled frame
    // boundary (the same lane as Rust). Its selector still evaluates using
    // the authored binding/source-order context. Ordinary property/builtin
    // reads require the ordered generated-read proof.
    const snapshot=mode!=="ordered-read";
    const exact=target.index===null&&(snapshot||target.targetSourceOrder<sourceOrder)?geometry.currentFrameElementIds?.().get(target.templateElementId):undefined;
    const row = exact?{generatedElementId:exact}:generatedOccurrenceRowFor(geometry, target.templateElementId, target.index, sourceOrder, resolveOccurrenceIndex,
      snapshot?undefined:{targetSourceOrder:target.targetSourceOrder,stagePath:target.stagePath});
    if (!row) return undefined;
    geometry.actualReads?.read(`element:${row.generatedElementId}`);
    if (geometry.activities.get(row.generatedElementId)?.activity === "disabled") {
      return { kind: "unavailable", reason: "disabled" };
    }
    const computed = geometrySnapshotFor(geometry, row.generatedElementId, target.stagePath);
    if (!computed) return undefined;
    if (!target.pointKey) return computed;
    return resolveDerivedPoint(computed, target.pointKey, new Map(geometry.elementsById)) ?? undefined;
  }
  const elementId=geometry.currentFrameElementIds?.().get(target.statementId)??target.statementId;
  geometry.actualReads?.read(`element:${elementId}`);
  if (!geometry.elementsById.has(elementId)) return undefined;
  if (geometry.activities.get(elementId)?.activity === "disabled") {
    return { kind: "unavailable", reason: "disabled" };
  }
  const computed = geometrySnapshotFor(geometry, elementId, target.stagePath);
  if (!computed) return undefined;
  if (!target.pointKey) return computed;
  return resolveDerivedPoint(computed, target.pointKey, new Map(geometry.elementsById)) ?? undefined;
};

/**
 * Builds a resolver for a compiled nui 1 scalar program.
 */
export const createDocumentScalarBindingResolver = (
  program: ScalarProgram,
  geometry?: DocumentGeometryRuntime,
  inspection?: ScalarInspectionCapture
): ScalarBindingResolver => {
  const resolveGeometryCollectionLength = geometry
    ? (collectionValueId: string, _sourceOrder: number, frameLookup?: (bindingId: BindingId) => ScalarEvaluation, onRangeSourceError?: (issueCode: string) => void): number | undefined => {
        const node = geometry.geometryCollectionNodesByValueId?.get(collectionValueId);
        if (!node || !evaluator) return undefined;
        return geometryCollectionLengthForNode(
          node,
          order => ({ ...environmentFor(order), ...(frameLookup ? { lookupBinding: frameLookup } : {}) }),
          valueId => geometry.geometryCollectionNodesByValueId?.get(valueId),
          undefined, onRangeSourceError
        );
      }
    : undefined;
  const resolveGeometryTarget = geometry
    ? (target: ScalarExpressionResolvedGeometryTarget, sourceOrder: number): GeometryBuiltinTargetLookupResult | undefined => {
        return resolveDocumentGeometryTarget(geometry, target, sourceOrder, evaluateOccurrenceIndex);
      }
    : undefined;
  const resolveGeometryCollectionEndpoint: NonNullable<ScalarBindingResolver["resolveGeometryCollectionEndpoint"]> = (target, index, sourceOrder, frameLookup) => geometry
    ? resolveDocumentGeometryCollectionEndpoint(geometry, target, index,
        order => ({ ...environmentFor(order), ...(frameLookup ? { lookupBinding: frameLookup } : {}) }), sourceOrder)
    : { kind: "error", issueCode: "evaluation-collection-index-unavailable" };
  const resolveGeometryProperty = geometry
    ? (reference: TypedScalarGeometryPropertyReferenceNode, sourceOrder: number, observer?: OccurrenceIndexObserver): ScalarEvaluation =>
        resolveDocumentGeometryProperty(geometry, reference, sourceOrder, resolveGeometryCollectionLength,
          observer ? indexReaderForProperty(reference, evaluateOccurrenceIndex, observer) : evaluateOccurrenceIndex,
          undefined, resolveGeometryCollectionEndpoint)
    : undefined;
  const statements = new Map<BindingId, ScalarProgramStatement>();
  const iterationOwners = new Set<BindingId>();
  for (const statement of program.statements) {
    statements.set(statement.bindingId, statement);
    if (statement.iterationOwnerBindingId) iterationOwners.add(statement.iterationOwnerBindingId);
  }
  const makeEvaluator = (
    capture?: ScalarInspectionCapture,
    iteration?: NonNullable<Parameters<typeof createLazyScalarProgramEvaluator>[7]>["iteration"]
  ) => createLazyScalarProgramEvaluator(
    program,
    resolveGeometryProperty,
    resolveGeometryTarget,
    resolveGeometryCollectionLength,
    resolveGeometryCollectionEndpoint,
    geometry?.serviceGeometryDemand,
    capture,
    { statements, actualReads: geometry?.actualReads, withGeneratedReadBinding:geometry?.generatedReadAvailability?.withBinding, resolveIterationRecord: geometry?.resolveIterationRecord, resolveLoopMember:geometry?.resolveLoopMember,resolveLoopMemberRecord:geometry?.resolveLoopMemberRecord, ...(iteration ? { iteration } : {}) }
  );
  const evaluator = makeEvaluator(inspection);
  const collectionResolver = evaluator.collectionResolver;
  const environmentFor: (sourceOrder: number) => ScalarEvaluationEnvironment = (sourceOrder) => ({
    ...collectionResolver?.environmentFor(sourceOrder),
    lookupBinding: evaluator.resolve,
    lookupGeometryProperty: (reference) => resolveDocumentGeometryProperty(geometry!, reference, sourceOrder, resolveGeometryCollectionLength, evaluateOccurrenceIndex, undefined, resolveGeometryCollectionEndpoint),
    lookupGeometryTarget: (target) => resolveDocumentGeometryTarget(geometry!, target, sourceOrder, evaluateOccurrenceIndex),
    lookupGeometryCollectionEndpoint: (target, index) => resolveGeometryCollectionEndpoint(target, index, sourceOrder)
  });
  const evaluateOccurrenceIndex = (expression: TypedScalarExpression, sourceOrder: number,
    observer?: OccurrenceIndexObserver): ScalarEvaluation => {
    const environment = environmentFor(sourceOrder);
    return evaluateTypedExpression(expression, observer ? { ...environment, onExpressionEvaluated: observer } : environment);
  };

  return {
    resolveBinding: evaluator.resolve,
    peekBinding:evaluator.peek,
    forIteration: (activeIterationBindingIds, binders, observer) => {
      if (![...activeIterationBindingIds].some(owner => iterationOwners.has(owner))) return evaluator.resolve;
      return makeEvaluator(observer?.capture, {
        activeIterationBindingIds,
        ...(observer ? { onStableCache: observer.onStableCache } : {}),
        lookupOutsideFrame: (bindingId) => {
          const binder = binders.get(bindingId);
          if (binder) return binder;
          // The document resolver rejects declarations owned by a different or
          // inactive iteration frame instead of consulting a cached outer value.
          return evaluator.resolve(bindingId);
        }
      }).resolve;
    },
    resolveGeometryCollectionEndpoint,
    ...(collectionResolver ? {
      resolveCollectionIndex: (collectionValueId, index, elementType, collectionLength, targetSourceOrder, sourceOrder,localBindings) =>
        collectionResolver.environmentFor(sourceOrder,localBindings).lookupCollectionIndex!(collectionValueId, index, elementType, collectionLength, targetSourceOrder),
      resolveCollectionRecordField: (collectionValueId, index, field, sourceOrder,snapshot) =>
        collectionResolver.recordFieldFor(collectionValueId, index, field, sourceOrder,new Set(),snapshot?.localBindings,snapshot?.collectionCarrySnapshots),
      selectRecordIterationSource:collectionResolver.selectRecordIterationSource,
      resolveCollectionLength: (collectionValueId, sourceOrder,localBindings) => collectionResolver.environmentFor(sourceOrder,localBindings).lookupCollectionLength!(collectionValueId),
      resolveCollectionLengthEvaluation: (collectionValueId, sourceOrder,localBindings) =>
        collectionResolver.environmentFor(sourceOrder,localBindings).lookupCollectionLengthEvaluation!(collectionValueId),
      resolveOptionalMember: (target, type, sourceOrder) =>
        collectionResolver.environmentFor(sourceOrder).lookupOptionalMember!(target, type)
    } : {}),
    ...(resolveGeometryCollectionLength ? { resolveGeometryCollectionLength } : {}),
    finalize: demanded => finalizeScalarProgramEvaluation(program,evaluator,demanded)
  };
};

/** Task 31's live document adapter for a Task 30 graph with linear sets. */
export const createDocumentLinearScalarBindingResolver = (
  graph: BindingVersionGraph,
  geometry?: DocumentGeometryRuntime,
  collectionValues?: readonly ScalarProgramCollection[],
  getDependencyExecutionPositionByVersionId?: () => ReadonlyMap<string, number>,
  getEarlyDependencyVersionIds?: () => ReadonlySet<string>,
  inspection?: ScalarInspectionCapture
): LinearScalarBindingResolver => {
  const resolveGeometryCollectionLength = geometry
    ? (collectionValueId: string, _sourceOrder: number, frameLookup?: (bindingId: BindingId) => ScalarEvaluation, onRangeSourceError?: (issueCode: string) => void): number | undefined => {
        const node = geometry.geometryCollectionNodesByValueId?.get(collectionValueId);
        if (!node || !evaluator) return undefined;
        return geometryCollectionLengthForNode(
          node,
          order => ({ ...environmentFor(order), ...(frameLookup ? { lookupBinding: frameLookup } : {}) }),
          valueId => geometry.geometryCollectionNodesByValueId?.get(valueId),
          undefined, onRangeSourceError
        );
      }
    : undefined;
  const resolveGeometryTarget = geometry
    ? (target: ScalarExpressionResolvedGeometryTarget, sourceOrder: number, observer?: OccurrenceIndexObserver): GeometryBuiltinTargetLookupResult | undefined => {
        const borrowed = target.kind === "forGroupOccurrence" && observer ? target.index : undefined;
        return resolveDocumentGeometryTarget(geometry, target, sourceOrder, borrowed
          ? (expression, order) => evaluateOccurrenceIndex(expression, order, expression === borrowed ? observer : undefined)
          : evaluateOccurrenceIndex);
      }
    : undefined;
  function environmentFor(sourceOrder: number): ScalarEvaluationEnvironment {
    return {
      lookupBinding: evaluator.resolveCurrent,
      lookupGeometryProperty: (reference) => resolveDocumentGeometryProperty(geometry!, reference, sourceOrder, resolveGeometryCollectionLength, evaluateOccurrenceIndex, undefined, resolveGeometryCollectionEndpoint),
      lookupGeometryTarget: (target) => resolveDocumentGeometryTarget(geometry!, target, sourceOrder, evaluateOccurrenceIndex),
      ...collectionResolver?.environmentFor(sourceOrder)
    };
  }
  const resolveGeometryCollectionEndpoint: NonNullable<ScalarBindingResolver["resolveGeometryCollectionEndpoint"]> = (target, index, sourceOrder, frameLookup) => geometry
    ? resolveDocumentGeometryCollectionEndpoint(geometry, target, index,
        order => ({ ...environmentFor(order), ...(frameLookup ? { lookupBinding: frameLookup } : {}) }), sourceOrder)
    : { kind: "error", issueCode: "evaluation-collection-index-unavailable" };
  const resolveGeometryProperty = geometry
    ? (reference: TypedScalarGeometryPropertyReferenceNode, sourceOrder: number, observer?: OccurrenceIndexObserver): ScalarEvaluation =>
        resolveDocumentGeometryProperty(geometry, reference, sourceOrder, resolveGeometryCollectionLength,
          observer ? indexReaderForProperty(reference, evaluateOccurrenceIndex, observer) : evaluateOccurrenceIndex,
          undefined, resolveGeometryCollectionEndpoint)
    : undefined;
  const evaluator = createIncrementalLinearMutationEvaluator(
    graph,
    resolveGeometryProperty,
    resolveGeometryTarget,
    collectionValues,
    resolveGeometryCollectionLength,
    resolveGeometryCollectionEndpoint,
    getEarlyDependencyVersionIds,
    geometry?.serviceGeometryDemand,
    inspection,
    geometry?.resolveIterationRecord,
    geometry?.actualReads,
    geometry?.generatedReadAvailability?.withBinding,geometry?.resolveLoopMember,geometry?.resolveLoopMemberRecord
  );
  const collectionResolver = createScalarProgramCollectionResolver(
    { collectionValues },
    geometry?.actualReads ? id => {
      geometry.actualReads!.read(`binding:${id}`);
      return evaluator.resolveCurrent(id);
    } : evaluator.resolveCurrent,
    resolveGeometryProperty,
    resolveGeometryTarget,
    resolveGeometryCollectionLength,
    (valueId, sourceOrder, snapshots) => (snapshots ? undefined : geometry?.resolveIterationRecord?.(valueId)) ??
      evaluator.resolveCollectionSnapshot(valueId, sourceOrder),
    resolveGeometryCollectionEndpoint,
    geometry?.actualReads,geometry?.resolveLoopMember,geometry?.resolveLoopMemberRecord
  );
  const evaluateOccurrenceIndex = (expression: TypedScalarExpression, sourceOrder: number,
    observeIndex?: OccurrenceIndexObserver): ScalarEvaluation => evaluateTypedExpression(expression, {
    ...(observeIndex ? { onExpressionEvaluated: observeIndex } : {}),
    lookupBinding: evaluator.resolveCurrent,
    lookupGeometryProperty: (reference) => resolveDocumentGeometryProperty(geometry!, reference, sourceOrder, resolveGeometryCollectionLength, evaluateOccurrenceIndex, undefined, resolveGeometryCollectionEndpoint),
    lookupGeometryTarget: (target) => resolveDocumentGeometryTarget(geometry!, target, sourceOrder, evaluateOccurrenceIndex),
    ...collectionResolver?.environmentFor(sourceOrder),
    // The ordinary collection environment supplies an unobserved lookup.
    // Within a borrowed index, retain the request-local observer for the
    // exact index of a reached nested property as well.
    ...(observeIndex && resolveGeometryProperty ? {
      lookupGeometryProperty: reference => resolveGeometryProperty(reference, sourceOrder, observeIndex)
    } : {})
  });
  return {
    setModuleDemand:evaluator.setModuleDemand,
    advanceTo: (position, dependencyReadyVersionIds, dependencyScheduledPrerequisiteVersionIdsByVersionId) => evaluator.advanceTo(
      position,
      getDependencyExecutionPositionByVersionId?.(),
      false,
      dependencyReadyVersionIds,
      dependencyScheduledPrerequisiteVersionIdsByVersionId
    ),
    registerConditionalResult: evaluator.registerConditionalResult,
    hasCollectionCarrySnapshot:evaluator.hasCollectionCarrySnapshot,
    retainOrderedFrame:evaluator.retainOrderedFrame,
    withRetainedOrderedFrame:evaluator.withRetainedOrderedFrame,
    resolveBinding: evaluator.resolveCurrent,
    peekBinding:evaluator.peekCurrent,
    resolveGeometryCollectionEndpoint,
    ...(collectionResolver ? {
      resolveCollectionIndex: (collectionValueId, index, elementType, collectionLength, targetSourceOrder, sourceOrder,localBindings) =>
        evaluator.resolveCollectionIndex(collectionValueId, index, elementType, collectionLength, targetSourceOrder, sourceOrder,localBindings),
      resolveCollectionRecordField: (collectionValueId, index, field, sourceOrder,snapshot) =>
        collectionResolver.recordFieldFor(collectionValueId, index, field, sourceOrder,new Set(),snapshot?.localBindings,snapshot?.collectionCarrySnapshots),
      selectRecordIterationSource:collectionResolver.selectRecordIterationSource,
      resolveCollectionLength: (collectionValueId, sourceOrder,localBindings) => evaluator.resolveCollectionLength(collectionValueId, sourceOrder,localBindings),
      resolveCollectionLengthEvaluation: (collectionValueId, sourceOrder,localBindings) =>
        evaluator.resolveCollectionLengthEvaluation(collectionValueId, sourceOrder,localBindings),
      resolveOptionalMember: (target, type, sourceOrder) =>
        collectionResolver.environmentFor(sourceOrder).lookupOptionalMember!(target, type)
    } : {}),
    ...(resolveGeometryCollectionLength ? { resolveGeometryCollectionLength } : {}),
    finalize: (position, dependencyScheduledPrerequisiteVersionIdsByVersionId) => evaluator.finalize(
      position,
      getDependencyExecutionPositionByVersionId?.(),
      dependencyScheduledPrerequisiteVersionIdsByVersionId
    ),
    runForGroup: evaluator.runForGroup
  };
};

/**
 * Evaluates `program`'s declarations against a document already evaluated by
 * `evaluateElements` - a convenience
 * wrapper for callers that only need the whole-document result with no
 * mid-run property lookups of their own.
 */
export const evaluateDocumentScalarProgram = (program: ScalarProgram): ScalarProgramEvaluation =>
  createDocumentScalarBindingResolver(program).finalize();
