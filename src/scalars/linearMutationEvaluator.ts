import {materializeCollectionCarrySnapshot,resolveCollectionCarrySnapshot} from "./collectionCarrySnapshot";
import type { ScalarInspectionCapture } from "./scalarInspection";
// Incremental Task 31/33 mutation evaluator. It consumes Task 30's completed
// graph and runtime Task 25 statement-branch results. Frame prerequisite
// lookup can evaluate compiler-provided scalar guards in the current frame;
// source parsing, resolution and statement-branch selection stay outside.
import type { BindingId } from "@nuinuicad/nui-language";
import type {
  BindingControlOwner,
  BindingReadPosition,
  BindingVersion,
  BindingVersionGraph,
  BindingVersionId,
  ImmutableForGroupPlan
} from "@nuinuicad/nui-language";
import {
  evaluateTypedExpressionWithGeometryDemands,
  type GeometryMaterializationService,
  type GeometryBuiltinTargetLookupResult,
  type GeometryCollectionEndpointLookupResult
} from "./expressionEvaluator";
import {
  createScalarProgramCollectionResolver,
  type ScalarProgramCollectionSnapshot
} from "./declarationEvaluator";
import {
  createForGroupExecutionEnvironment,
  type ForGroupExecutionFrame,
  type ForGroupExecutionRunOutcome,
  type ForGroupIterationContext
} from "@nuinuicad/nui-language";
import { scalarValueMatchesType, type ScalarEvaluation, type ScalarExpressionType } from "@nuinuicad/nui-language";
import { isScalarExpressionTypeAssignable } from "@nuinuicad/nui-language";
import type { ScalarProgramCollection } from "@nuinuicad/nui-language";
import type {
  ScalarExpressionResolvedGeometryTarget,
  TypedScalarExpression,
  TypedScalarGeometryPropertyReferenceNode
} from "@nuinuicad/nui-language";

export type BindingVersionRuntimeHistory = {
  versionId: BindingVersionId;
  statementId: string;
  bindingId: BindingId;
  status: "executed" | "poisoned" | "inactive-control" | "skipped-control";
  evaluation?: ScalarEvaluation;
};

export type LinearMutationEvaluation = {
  resultsByBindingId: ReadonlyMap<BindingId, ScalarEvaluation>;
  historyByVersionId: ReadonlyMap<BindingVersionId, BindingVersionRuntimeHistory>;
};

export type RetainedOrderedFrameSelection={
  requiredBindings:ReadonlySet<BindingId>;
  pendingBindings:ReadonlySet<BindingId>;
  requiredControls:ReadonlySet<string>;
  pendingControls:ReadonlySet<string>;
  collectionCarries:ReadonlySet<string>;
};
export type RetainedOrderedFrameContext={
  frame:ForGroupExecutionFrame<ScalarEvaluation>;
  control:(owner:string)=>"then"|"else"|null|undefined;
  settleControl:(owner:string,branch:"then"|"else"|null)=>void;
  collectionSnapshots:ReadonlyMap<string,ScalarProgramCollectionSnapshot>;
};

/** Snapshot only the compiler-selected ordered facts. Absent controls remain
 * explicitly pending or unavailable; collection values do not fall through
 * to another frame. Local slots/controls are admitted once. */
export const captureRetainedOrderedFrame=(
  frame:ForGroupExecutionFrame<ScalarEvaluation>,selection:RetainedOrderedFrameSelection,
  conditionalResult:(owner:string)=>"then"|"else"|null|undefined,
  collectionSnapshots:ReadonlyMap<string,ScalarProgramCollectionSnapshot>
):RetainedOrderedFrameContext=>{
  const values=new Map<string,"then"|"else"|null>(),pending=new Set(selection.pendingControls);
  for(const owner of pending)if(conditionalResult(owner)!==undefined)throw Error("Retained control already settled");
  for(const owner of selection.requiredControls){
    if(pending.has(owner))continue;
    const value=conditionalResult(owner);
    if(value===undefined)throw Error("Missing retained control");
    values.set(owner,value);
  }
  const selectedCollections=new Map<string,ScalarProgramCollectionSnapshot>();
  for(const id of selection.collectionCarries){
    const value=collectionSnapshots.get(id);
    if(!value)throw Error("Missing retained collection carry");
    selectedCollections.set(id,value);
  }
  return {frame:frame.retain(selection.requiredBindings,selection.pendingBindings),
    control:owner=>values.get(owner),
    settleControl:(owner,branch)=>{
      if(!pending.delete(owner))throw Error("Unadmitted retained control");
      values.set(owner,branch);
    },collectionSnapshots:selectedCollections};
};

export type IncrementalLinearMutationEvaluator = {
  setModuleDemand: (sparseBindingIds:ReadonlySet<BindingId>,demandedBindingIds:ReadonlySet<BindingId>)=>void;
  advanceTo: (
    position: BindingReadPosition,
    dependencyExecutionPositionByVersionId?: ReadonlyMap<BindingVersionId, number>,
    flushUnranked?: boolean,
    dependencyReadyVersionIds?: ReadonlySet<BindingVersionId>,
    dependencyScheduledPrerequisiteVersionIdsByVersionId?: ReadonlyMap<BindingVersionId, readonly BindingVersionId[]>
  ) => void;
  /** Records Task 25's already-evaluated result exactly once for this owner. */
  registerConditionalResult: (ownerStatementId: string, branch: "then" | "else" | null) => void;
  retainOrderedFrame: (frame:ForGroupExecutionFrame<ScalarEvaluation>,selection:RetainedOrderedFrameSelection)=>RetainedOrderedFrameContext;
  hasCollectionCarrySnapshot:(id:string)=>boolean;
  withRetainedOrderedFrame:<T>(context:RetainedOrderedFrameContext,run:()=>T)=>T;
  resolveCurrent: (bindingId: BindingId) => ScalarEvaluation;
  peekCurrent:(bindingId:BindingId)=>ScalarEvaluation|undefined;
  resolveCollectionValueId: (collectionValueId: string, sourceOrder: number) => string | undefined;
  resolveCollectionSnapshot: (collectionValueId: string, sourceOrder: number) => ScalarProgramCollectionSnapshot | undefined;
  resolveCollectionIndex: (collectionValueId: string, index: number, elementType: ScalarExpressionType, collectionLength: number | null, targetSourceOrder: number, sourceOrder: number,localBindings?:ReadonlyMap<BindingId,ScalarEvaluation>) => ScalarEvaluation;
  resolveCollectionLength: (collectionValueId: string, sourceOrder: number,localBindings?:ReadonlyMap<BindingId,ScalarEvaluation>) => number | undefined;
  resolveCollectionLengthEvaluation: (collectionValueId: string, sourceOrder: number,localBindings?:ReadonlyMap<BindingId,ScalarEvaluation>) => number | Extract<ScalarEvaluation, { status: "error" }> | undefined;
  finalize: (
    position: BindingReadPosition,
    dependencyExecutionPositionByVersionId?: ReadonlyMap<BindingVersionId, number>,
    dependencyScheduledPrerequisiteVersionIdsByVersionId?: ReadonlyMap<BindingVersionId, readonly BindingVersionId[]>
  ) => LinearMutationEvaluation;
  runForGroup: (
    plan: ForGroupExecutionExecutionPlan,
    executeStatement: (statement: ForGroupExecutionStatement, context: ForGroupExecutionExecutionContext) => ForGroupExecutionRunOutcome
  ) => ForGroupExecutionRunOutcome;
};

/** Statements are supplied from the compiler's existing element map only. */
export type ForGroupExecutionStatement = {
  sourceOrder: number;
  kind: "element" | "exit";
  templateElementId?: string;
};
export type ForGroupExecutionExecutionPlan = {
  ownerStatementId: string;
  onDemandedBinding?: (binding: BindingId, failed: boolean) => void;
  ordinaryFrameDemand?:(evaluate:(expression:TypedScalarExpression, sourceOrder?:number)=>ScalarEvaluation)=>ReadonlySet<string>|undefined;
  ordinaryFrameBindingRequiresDemand?:(binding:BindingId)=>boolean;
  /** The document's actual frame dependency frontier may admit a version
   * before its ordinary execution. Resume uses the original retained frame. */
  retainVersion?:(version:BindingVersion,frame:ForGroupExecutionFrame<ScalarEvaluation>,
    resume:(context:RetainedOrderedFrameContext)=>ScalarEvaluation|undefined)=>boolean;

  frameDemands?:ReadonlyMap<number,ReadonlySet<string>>;
  activeBindingPrerequisites?: (
    endpointId: string, evaluateController: (expression: TypedScalarExpression, locals: ReadonlyMap<BindingId, ScalarEvaluation>) => ScalarEvaluation
  ) => { bindings: readonly BindingId[]; pending: boolean };
  loopScopeId: string;
  iterationBindingId: BindingId;
  iterationValues: readonly number[];
  iterationValueOverrides?: readonly ScalarEvaluation[];
  iterationRecordFieldOverrides?: readonly ReadonlyMap<BindingId, ScalarEvaluation>[];
  readIterationRecordFields?: (index: number) => ReadonlyMap<BindingId, ScalarEvaluation>;
  statements: readonly ForGroupExecutionStatement[];
  /** The document owner refreshes frame-local geometry before scalar execution. */
  onIterationStart?: (iterationIndex: number) => void;
  /** Read only the selected declaration produced by this iteration, not its history. */
  inspectionDeclaration?: {
    versionId: BindingVersionId;
    captureForFrame?: (frame: ForGroupExecutionFrame<ScalarEvaluation>) => ScalarInspectionCapture | undefined;
    onDeclared: (frame: ForGroupExecutionFrame<ScalarEvaluation>, evaluation: ScalarEvaluation) => void;
  };
  /** Selected full scalar carry root, observed only at the real seed/next slot publication. */
  inspectionCarryPhase?: {
    kind: "seed" | "next";
    bindingId: BindingId;
    nextBindingId: BindingId;
    onCommitted: (value: ScalarEvaluation) => void;
  };
  /** Inspection-only observation of the actual completed frame, after commits. */
  onInspectionCommitted?: (
    frame: ForGroupExecutionFrame<ScalarEvaluation>,
    context: Omit<ForGroupExecutionExecutionContext, "statement">
  ) => void;
  /** Resolve pending demand in the actual incoming recurrence frame before any consumer. */
  frameReceipt?: (ordinal:number,evaluate:(expression:TypedScalarExpression)=>ScalarEvaluation,sourceEndpoint?:string)=>boolean;
  allowsCarrySeed?:(id:BindingId)=>boolean;
  allowsCarryNext?:(ordinal:number,id:BindingId)=>boolean;
  /** Called after the loop body's immutable carry snapshot has been committed. */
  onIterationComplete?: (
    frame: ForGroupExecutionFrame<ScalarEvaluation>,
    context: Omit<ForGroupExecutionExecutionContext, "statement">,
    incomingBindings: ReadonlyMap<BindingId, ScalarEvaluation>
  ) => ForGroupExecutionRunOutcome | void;
};
export type ForGroupExecutionExecutionContext = {
  frame?:ForGroupExecutionFrame<ScalarEvaluation>;
  iterationIndex: number;
  iterationValue: number;
};

/** Document versions can use the dependency order, but loop versions
 * must stay inside their per-iteration scheduler. Branch-local versions
 * still require their existing runtime control result before execution. */
export const isDocumentDependencyScheduledVersion = (version: BindingVersion): boolean =>
  version.control.kind === "linear" ||
  (version.control.kind === "conditionalBranch" &&
    !version.control.ownerChain.some(owner => owner.kind === "forGroup"));

const unavailable = (bindingId: BindingId): ScalarEvaluation => ({
  status: "error", type: { kind: "number" }, issueCode: "evaluation-binding-unavailable", bindingId
});

const poisoned = (version: BindingVersion): ScalarEvaluation => ({
  status: "error", type: version.declaredType, issueCode: "poisoned-binding", bindingId: version.bindingId
});

const resultForDeclaredType = (evaluation: ScalarEvaluation, declaredType: ScalarExpressionType): ScalarEvaluation => {
  if (evaluation.status === "error") return { ...evaluation, type: declaredType };
  if (isScalarExpressionTypeAssignable(evaluation.type, declaredType) && scalarValueMatchesType(declaredType, evaluation.value)) {
    return { ...evaluation, type: declaredType };
  }
  return { status: "error", type: declaredType, issueCode: "evaluation-runtime-value-type-mismatch" };
};

const isBeforeOrAt = (version: BindingVersion, position: BindingReadPosition): boolean =>
  position.kind === "beforeStatement" ? version.sourceOrder < position.sourceOrder : version.sourceOrder <= position.sourceOrder;

const statementIdFor = (version: BindingVersion): string => version.id;

/**
 * Task 35 supports forGroup owners, but the caller must separately prove its
 * compiled element-owner metadata is canonical before it sends the graph to
 * Rust. This helper deliberately says nothing about that payload join.
 */
export const isRustLinearMutationEligible = (graph: BindingVersionGraph): boolean =>
  graph.requiresExecutionOrdering === true &&
  graph.versions.every((version) => version.control.ownerChain.every((owner) =>
    owner.kind === "conditionalBranch" || owner.kind === "forGroup"
  ));

type ScopeFrame = { scopeId: string; exitSourceOrder: number; localBindingIds: Set<BindingId> };
type GeometryCollectionEndpointResolver = (
  target: Extract<ScalarExpressionResolvedGeometryTarget, { kind: "geometryCollectionIndex" }>,
  index: number,
  sourceOrder: number
) => GeometryCollectionEndpointLookupResult;

const conditionalOwners = (graph: BindingVersionGraph): ReadonlyMap<string, readonly Extract<BindingControlOwner, { kind: "conditionalBranch" }>[]> => {
  const byId = new Map<string, Extract<BindingControlOwner, { kind: "conditionalBranch" }>[]>() ;
  for (const version of graph.versions) for (const owner of version.control.ownerChain) {
    if (owner.kind !== "conditionalBranch") continue;
    const entries = byId.get(owner.ownerStatementId) ?? [];
    if (!entries.some((entry) => entry.branch === owner.branch && entry.scopeId === owner.scopeId)) entries.push(owner);
    byId.set(owner.ownerStatementId, entries);
  }
  return byId;
};

/**
 * One monotonic cursor, active slots only, && explicit branch frames. Frames
 * are retired from Task 30's recorded lexical exits, never inferred by
 * replaying source structure || scanning document text.
 */
export const createIncrementalLinearMutationEvaluator = (
  graph: BindingVersionGraph,
  resolveGeometryProperty?: (reference: TypedScalarGeometryPropertyReferenceNode, sourceOrder: number,
    observeIndex?: import("./scalarInspection").ScalarInspectionFrame["observe"]) => ScalarEvaluation,
  resolveGeometryTarget?: (target: ScalarExpressionResolvedGeometryTarget, sourceOrder: number,
    observeIndex?: import("./scalarInspection").ScalarInspectionFrame["observe"]) => GeometryBuiltinTargetLookupResult | undefined,
  collectionValues?: readonly ScalarProgramCollection[],
  resolveCollectionLength?: (collectionValueId: string, sourceOrder: number) => number | undefined,
  resolveGeometryCollectionEndpoint?: GeometryCollectionEndpointResolver,
  getEarlyDependencyVersionIds?: () => ReadonlySet<BindingVersionId>,
  serviceGeometryDemand?: GeometryMaterializationService,
  inspection?: ScalarInspectionCapture,
  resolveIterationRecord?: (valueId: string) => ScalarProgramCollectionSnapshot | undefined,
  reads?: import("./actualReads").ActualReads,
  withGeneratedReadBinding?: <T>(bindingId:BindingId,evaluate:()=>T)=>T,
  resolveLoopMember?:import("./expressionEvaluator").ScalarLoopMemberResolver,
  resolveLoopMemberRecord?:import("./declarationEvaluator").LoopMemberRecordResolver
): IncrementalLinearMutationEvaluator => {
  const evaluateTypedExpression: typeof import("./expressionEvaluator").evaluateTypedExpression = (expression, environment) =>
    evaluateTypedExpressionWithGeometryDemands(expression, environment, serviceGeometryDemand);
  const currentByBindingId = new Map<BindingId, ScalarEvaluation>();
  const historyByVersionId = new Map<BindingVersionId, BindingVersionRuntimeHistory>();
  const conditionalResultByOwnerId = new Map<string, "then" | "else" | null>();
  // A conditional inside a forGroup is evaluated once per iteration. Keeping
  // those results in a stack prevents an outer iteration from leaking its
  // branch decision into the next iteration || a sibling nested loop.
  const loopConditionalResults: Map<string, "then" | "else" | null>[] = [];
  const frames: ScopeFrame[] = [];
  const ownersById = conditionalOwners(graph);
  const finalBindingIds = new Set(graph.versions.filter((version) =>
    version.kind === "declare" && version.control.ownerChain.length === 0
  ).map((version) => version.bindingId));
  const declarationBindingOrder = graph.versions.filter((version) =>
    version.kind === "declare" && finalBindingIds.has(version.bindingId)
  ).map((version) => version.bindingId);
  const carryBindingOrder = [...(graph.immutableForGroups?.values() ?? [])].flatMap((plan) =>
    plan.carries.map((carry) => carry.bindingId)
  );
  const finalBindingOrder = [...new Set([...declarationBindingOrder, ...carryBindingOrder])];
  const collectionCarrySnapshots = new Map<string, ScalarProgramCollectionSnapshot>();
  let activeCollectionCarrySnapshots: ReadonlyMap<string, ScalarProgramCollectionSnapshot> = collectionCarrySnapshots;
  const collectionValuesById = new Map((collectionValues ?? []).map((value) => [value.valueId, value] as const));
  let nextVersionIndex = 0;
  const pendingDependencyVersions = new Map<BindingVersionId, BindingVersion>();
  let moduleDemand: {sparse:ReadonlySet<BindingId>;demanded:ReadonlySet<BindingId>}|undefined;
  const moduleBindingIsDemanded=(id:BindingId)=>!moduleDemand?.sparse.has(id)||moduleDemand.demanded.has(id);
  const setModuleDemand:IncrementalLinearMutationEvaluator["setModuleDemand"]=(sparse,demanded)=>{
    moduleDemand={sparse,demanded};
  };

  const retainedDependencyScopes = new Set<string>();
  const queueDependencyVersion = (version: BindingVersion) => {
    if (historyByVersionId.has(version.id)) return;
    pendingDependencyVersions.set(version.id, version);
    // A later statement can provide geometry to an earlier selected branch.
    // Retain its compiler-resolved frames until the document graph drains.
    // Unselected branches never open a frame; loops use their own scheduler.
    for (const owner of version.control.ownerChain) {
      if (owner.kind === "conditionalBranch") retainedDependencyScopes.add(owner.scopeId);
    }
  };
  let activeLoopEnvironment: ReturnType<typeof createForGroupExecutionEnvironment<ScalarEvaluation>> | undefined;
  let activeRetainedContext:RetainedOrderedFrameContext|undefined;
  const withRetainedOrderedFrame=<T>(context:RetainedOrderedFrameContext,run:()=>T):T=>{
    const previous=activeRetainedContext,collections=activeCollectionCarrySnapshots;
    activeRetainedContext=context;activeCollectionCarrySnapshots=context.collectionSnapshots;
    try{return run();}finally{activeRetainedContext=previous;activeCollectionCarrySnapshots=collections;}
  };
  const conditionalResultFor = (ownerStatementId: string) => {
    if(activeRetainedContext)return activeRetainedContext.control(ownerStatementId);
    for (let index = loopConditionalResults.length - 1; index >= 0; index -= 1) {
      const result = loopConditionalResults[index].get(ownerStatementId);
      if (result !== undefined) return result;
    }
    return conditionalResultByOwnerId.get(ownerStatementId);
  };

  const resolveCurrent = (bindingId: BindingId): ScalarEvaluation => {
    const loopValue = activeRetainedContext?activeRetainedContext.frame.read(bindingId):activeLoopEnvironment?.read(bindingId);
    if (typeof loopValue === "number") {
      return { status: "ok", type: { kind: "number" }, value: { kind: "number", value: loopValue } };
    }
    if (loopValue) return loopValue;
    if(activeRetainedContext)return unavailable(bindingId);
    const current = currentByBindingId.get(bindingId);
    return current ?? unavailable(bindingId);
  };

  const collectionResolver = createScalarProgramCollectionResolver(
    { collectionValues },
    reads ? id => {
      reads.read(`binding:${id}`);
      return resolveCurrent(id);
    } : resolveCurrent,
    resolveGeometryProperty,
    resolveGeometryTarget,
    resolveCollectionLength,
    (collectionValueId, sourceOrder, capturedSnapshots) => {
      if (!capturedSnapshots) {
        const record = resolveIterationRecord?.(collectionValueId);
        if (record) return record;
      }
      reads?.read(`binding:${collectionValueId}`);
      const snapshots = capturedSnapshots ?? activeCollectionCarrySnapshots;
      const result = resolveCollectionCarrySnapshot(collectionValueId, sourceOrder, snapshots, new Map(), capturedSnapshots);
      return result;
    },
    resolveGeometryCollectionEndpoint,
    reads,resolveLoopMember,resolveLoopMemberRecord
  );

  const materializeCollectionSnapshot = (
    valueId:string,snapshot:ReadonlyMap<string,ScalarProgramCollectionSnapshot>,iterationBindings:ReadonlyMap<BindingId,ScalarEvaluation>
  )=>materializeCollectionCarrySnapshot(valueId,snapshot,iterationBindings,{
    collectionValuesById,collectionResolver,resolveCurrent,evaluateTypedExpression,reads,
    bindingIsPending:bindingId=>graph.versions.some(version=>version.bindingId===bindingId&&!historyByVersionId.has(version.id))
  });

  const retireFramesBefore = (sourceOrder: number) => {
    for (let index = frames.length - 1; index >= 0; index -= 1) {
      const frame = frames[index];
      if (frame.exitSourceOrder >= sourceOrder || retainedDependencyScopes.has(frame.scopeId)) continue;
      for (const bindingId of frame.localBindingIds) currentByBindingId.delete(bindingId);
      frames.splice(index, 1);
    }
  };

  const activeControl = (version: BindingVersion, insideLoop = false): "active" | "inactive" | "unsupported" => {
    for (const owner of version.control.ownerChain) {
      if (owner.kind === "forGroup") {
        if (!insideLoop) return "unsupported";
        continue;
      }
      const result = conditionalResultFor(owner.ownerStatementId);
      if (result !== owner.branch) return "inactive";
    }
    return "active";
  };

  const execute = (version: BindingVersion) => {
    if (!moduleBindingIsDemanded(version.bindingId)||historyByVersionId.has(version.id)) return;
    const control = activeControl(version);
    if (control !== "active") {
      historyByVersionId.set(version.id, {
        versionId: version.id, statementId: statementIdFor(version), bindingId: version.bindingId,
        status: control === "inactive" ? "inactive-control" : "skipped-control"
      });
      return;
    }
    const capture = inspection && version.kind === "declare" && !version.control.ownerChain.length &&
      version.initialState.kind !== "poisoned" && version.initializer
      ? inspection.frame({ bindingId: version.bindingId, sourceOrder: version.sourceOrder, versionId: version.id, statementId: statementIdFor(version), collectionDescriptor: id => collectionValuesById.size === collectionValues?.length ? collectionValuesById.get(id) : undefined }, version.initializer)
      : undefined;
    const observeGeometryProperty = capture?.geometryPropertyLookup;
    const observeGeneratedTarget = capture?.generatedTargetLookup;
    const evaluate = () => version.initialState.kind === "poisoned" || !version.initializer
      ? poisoned(version)
      : resultForDeclaredType(evaluateTypedExpression(version.initializer, {
        ...(capture ? { onExpressionEvaluated: capture.observe } : {}),
        ...(collectionResolver ? collectionResolver.environmentFor(version.sourceOrder) : {}),
        lookupBinding: reads ? id => {
          reads.read(`binding:${id}`);
          return resolveCurrent(id);
        } : resolveCurrent,
        ...(resolveCollectionLength ? {
          lookupCollectionLength: (collectionValueId: string) =>
            resolveCollectionLength(collectionValueId, version.sourceOrder) ??
            collectionResolver?.environmentFor(version.sourceOrder).lookupCollectionLength?.(collectionValueId)
        } : {}),
        ...(resolveGeometryProperty ? {
          lookupGeometryProperty: observeGeometryProperty
            ? reference => observeGeometryProperty(reference, observeIndex =>
                resolveGeometryProperty(reference, version.sourceOrder, observeIndex))
            : reference => resolveGeometryProperty(reference, version.sourceOrder)
        } : {}),
        ...(resolveGeometryTarget ? {
          lookupGeometryTarget: observeGeneratedTarget
            ? target => observeGeneratedTarget(target, observeIndex =>
                resolveGeometryTarget(target, version.sourceOrder, observeIndex))
            : target => resolveGeometryTarget(target, version.sourceOrder)
        } : {})
      }), version.declaredType);
    const evaluateWithinReads=()=>reads ? reads.version(version.bindingId, version.id, evaluate) : evaluate();
    const evaluation=withGeneratedReadBinding?withGeneratedReadBinding(version.bindingId,evaluateWithinReads):evaluateWithinReads();
    currentByBindingId.set(version.bindingId, evaluation);
    if (version.kind === "declare" && version.control.ownerChain.length) {
      const scopeId = version.control.ownerChain.at(-1)!.scopeId;
      let frame: ScopeFrame | undefined;
      for (let index = frames.length - 1; index >= 0; index -= 1) {
        if (frames[index].scopeId === scopeId) { frame = frames[index]; break; }
      }
      if (!frame) throw new Error(`conditional mutation local declaration has no active frame for ${scopeId}`);
      frame.localBindingIds.add(version.bindingId);
    }
    historyByVersionId.set(version.id, {
      versionId: version.id, statementId: statementIdFor(version), bindingId: version.bindingId,
      status: evaluation.status === "error" ? "poisoned" : "executed", evaluation
    });
    if (capture) inspection?.accept(capture, evaluation.status === "ok");
  };

  const dependencyScopeIsLive = (version: BindingVersion): boolean => {
    const owner = version.control.ownerChain.at(-1);
    return !owner || frames.some(frame => frame.scopeId === owner.scopeId);
  };

  const advanceDependencyReadyVersionsThrough = (
    executionPosition: number,
    dependencyExecutionPositionByVersionId: ReadonlyMap<BindingVersionId, number>,
    flushUnranked: boolean,
    dependencyReadyVersionIds?: ReadonlySet<BindingVersionId>,
    dependencyScheduledPrerequisiteVersionIdsByVersionId?: ReadonlyMap<BindingVersionId, readonly BindingVersionId[]>
  ): void => {
    const readyVersions = () => [...pendingDependencyVersions.values()].flatMap((version) => {
      const rank = dependencyExecutionPositionByVersionId.get(version.id);
      const prerequisitesExecuted = (dependencyScheduledPrerequisiteVersionIdsByVersionId?.get(version.id) ?? [])
        .every((prerequisiteVersionId) => historyByVersionId.has(prerequisiteVersionId));
      return rank !== undefined && rank <= executionPosition &&
        moduleBindingIsDemanded(version.bindingId) &&
        (!dependencyReadyVersionIds || dependencyReadyVersionIds.has(version.id)) && prerequisitesExecuted &&
        activeControl(version) === "active" && dependencyScopeIsLive(version)
        ? [{ version, rank }]
        : [];
    }).sort((left, right) =>
      left.rank - right.rank ||
      left.version.sourceOrder - right.version.sourceOrder ||
      left.version.id.localeCompare(right.version.id)
    );
    for (const versionId of getEarlyDependencyVersionIds?.() ?? []) {
      const version = graph.versionsById.get(versionId);
      if (version && isDocumentDependencyScheduledVersion(version) && !historyByVersionId.has(versionId)) {
        queueDependencyVersion(version);
      }
    }
    let ready = readyVersions();
    while (ready.length > 0) {
      for (const { version } of ready) {
        pendingDependencyVersions.delete(version.id);
        if (!historyByVersionId.has(version.id)) execute(version);
      }
      ready = readyVersions();
    }
    if (flushUnranked) {
      const remaining = [...pendingDependencyVersions.values()].sort((left, right) =>
        (dependencyExecutionPositionByVersionId.get(left.id) ?? Number.POSITIVE_INFINITY) -
          (dependencyExecutionPositionByVersionId.get(right.id) ?? Number.POSITIVE_INFINITY) ||
        left.sourceOrder - right.sourceOrder || left.id.localeCompare(right.id)
      );
      pendingDependencyVersions.clear();
      for (const version of remaining) {
        if (!moduleBindingIsDemanded(version.bindingId)||historyByVersionId.has(version.id)) continue;
        if (activeControl(version) === "active" && !dependencyScopeIsLive(version)) {
          historyByVersionId.set(version.id, {
            versionId: version.id, statementId: statementIdFor(version), bindingId: version.bindingId,
            status: "skipped-control"
          });
        } else execute(version);
      }
    }
  };

  const loopVersionsFor = (ownerStatementId: string): readonly BindingVersion[] => graph.versions.filter((version) => {
    const immutableCarryBindingIds = new Set(
      [...(graph.immutableForGroups?.values() ?? [])].flatMap((plan) => [
        ...plan.carries.flatMap((carry) => [carry.bindingId, ...(carry.nextBindingId ? [carry.nextBindingId] : [])]),
        ...(plan.geometryCarries?.map((carry) => carry.bindingId) ?? []),
        ...(plan.geometryCollectionCarries?.map((carry) => carry.bindingId) ?? [])
      ])
    );
    if (immutableCarryBindingIds.has(version.bindingId)) return false;
    const owners = version.control.ownerChain;
    const index = owners.findIndex((owner) => owner.kind === "forGroup" && owner.ownerStatementId === ownerStatementId);
    return index >= 0 && !owners.slice(index + 1).some((owner) => owner.kind === "forGroup");
  });

  const evaluateFrameExpression = (
    expression: TypedScalarExpression, sourceOrder: number,
    locals?: ReadonlyMap<BindingId, ScalarEvaluation>,
    inspectionFrame?: import("./scalarInspection").ScalarInspectionFrame
  ): ScalarEvaluation =>
    evaluateTypedExpression(expression, {
      ...(inspectionFrame ? { onExpressionEvaluated: inspectionFrame.observe } : {}),
      ...(collectionResolver ? collectionResolver.environmentFor(sourceOrder) : {}),
      lookupBinding: bindingId => {
        reads?.read(`binding:${bindingId}`);
        return locals?.get(bindingId) ?? resolveCurrent(bindingId);
      },
      ...(resolveCollectionLength ? {
        lookupCollectionLength: (collectionValueId: string) =>
          resolveCollectionLength(collectionValueId, sourceOrder) ??
          collectionResolver?.environmentFor(sourceOrder,locals).lookupCollectionLength?.(collectionValueId)
      } : {}),
      ...(resolveGeometryProperty ? {
        lookupGeometryProperty: inspectionFrame?.geometryPropertyLookup
          ? reference => inspectionFrame.geometryPropertyLookup!(reference, observeIndex =>
              resolveGeometryProperty(reference, sourceOrder, observeIndex))
          : reference => resolveGeometryProperty(reference, sourceOrder)
      } : {}),
      ...(resolveGeometryTarget ? {
        lookupGeometryTarget: inspectionFrame?.generatedTargetLookup
          ? target => inspectionFrame.generatedTargetLookup!(target, observeIndex =>
              resolveGeometryTarget(target, sourceOrder, observeIndex))
          : target => resolveGeometryTarget(target, sourceOrder)
      } : {})
    });

  let loopExecutionSequence=0;
  const latestLoopVersionSequence=new Map<BindingVersionId,number>();
  const retainVersionHistory=(version:BindingVersion,sequence:number,history:BindingVersionRuntimeHistory)=>{
    if(sequence<(latestLoopVersionSequence.get(version.id)??-1))return;
    latestLoopVersionSequence.set(version.id,sequence);historyByVersionId.set(version.id,history);
  };
  const executeLoopVersion = (version: BindingVersion, frame: ForGroupExecutionFrame<ScalarEvaluation>,
    inspectionDeclaration?: ForGroupExecutionExecutionPlan["inspectionDeclaration"],sequence=loopExecutionSequence++
  ) => {
    const control = activeControl(version, true);
    if (control !== "active") {
      retainVersionHistory(version,sequence,{
        versionId: version.id, statementId: statementIdFor(version), bindingId: version.bindingId,
        status: control === "inactive" ? "inactive-control" : "skipped-control"
      });
      return;
    }
    const capture = version.initializer && version.initialState.kind !== "poisoned"
      ? inspectionDeclaration?.captureForFrame?.(frame) : undefined;
    const witness = version.initializer ? capture?.frame({
      bindingId: version.bindingId, sourceOrder: version.sourceOrder, versionId: version.id, statementId: statementIdFor(version)
    }, version.initializer) : undefined;
    const evaluate = () => version.initialState.kind === "poisoned" || !version.initializer
      ? poisoned(version)
      : resultForDeclaredType(evaluateFrameExpression(version.initializer, version.sourceOrder, undefined, witness), version.declaredType);
    const evaluation = reads ? reads.local(version.bindingId, evaluate) : evaluate();
    if (witness) capture?.accept(witness, evaluation.status === "ok");
    const isLoopLocal = version.control.ownerChain.length > 0;
    if (isLoopLocal) {
      frame.declareLocal(version.bindingId, evaluation);
      inspectionDeclaration?.onDeclared(frame, evaluation);
    } else frame.commit(version.bindingId, evaluation);
    retainVersionHistory(version,sequence,{
      versionId: version.id, statementId: statementIdFor(version), bindingId: version.bindingId,
      status: evaluation.status === "error" ? "poisoned" : "executed", evaluation
    });
  };

  const advanceTo = (
    position: BindingReadPosition,
    dependencyExecutionPositionByVersionId?: ReadonlyMap<BindingVersionId, number>,
    flushUnranked = false,
    dependencyReadyVersionIds?: ReadonlySet<BindingVersionId>,
    dependencyScheduledPrerequisiteVersionIdsByVersionId?: ReadonlyMap<BindingVersionId, readonly BindingVersionId[]>
  ): void => {
    const dependencyScheduleActive = dependencyExecutionPositionByVersionId !== undefined &&
      position.dependencyExecutionPosition !== undefined;
    while (nextVersionIndex < graph.versions.length) {
      const version = graph.versions[nextVersionIndex];
      if (!isBeforeOrAt(version, position)) break;
      retireFramesBefore(version.sourceOrder);
      nextVersionIndex += 1;
      if (dependencyScheduleActive &&
        isDocumentDependencyScheduledVersion(version) &&
        (dependencyExecutionPositionByVersionId!.has(version.id)||
          (moduleDemand?.sparse.has(version.bindingId)&&!moduleBindingIsDemanded(version.bindingId)))) {
        queueDependencyVersion(version);
        continue;
      }
      if (dependencyScheduleActive) {
        advanceDependencyReadyVersionsThrough(
          position.dependencyExecutionPosition!,
          dependencyExecutionPositionByVersionId!,
          false,
          dependencyReadyVersionIds,
          dependencyScheduledPrerequisiteVersionIdsByVersionId
        );
      }
      execute(version);
    }
    retireFramesBefore(position.sourceOrder);
    if (dependencyScheduleActive) {
      advanceDependencyReadyVersionsThrough(
        position.dependencyExecutionPosition!,
        dependencyExecutionPositionByVersionId!,
        flushUnranked,
        dependencyReadyVersionIds,
        dependencyScheduledPrerequisiteVersionIdsByVersionId
      );
    }
  };

  const registerConditionalResult = (ownerStatementId: string, branch: "then" | "else" | null): void => {
    if(activeRetainedContext){activeRetainedContext.settleControl(ownerStatementId,branch);return;}
    const loopResults = loopConditionalResults.at(-1);
    if (loopResults) {
      if (loopResults.has(ownerStatementId)) {
        throw new Error(`conditional mutation owner ${ownerStatementId} was evaluated twice in one forGroup iteration`);
      }
      loopResults.set(ownerStatementId, branch);
      return;
    }
    if (conditionalResultByOwnerId.has(ownerStatementId)) throw new Error(`conditional mutation owner ${ownerStatementId} was evaluated twice`);
    const owners = ownersById.get(ownerStatementId);
    if (!owners) throw new Error(`conditional mutation received an unknown owner ${ownerStatementId}`);
    conditionalResultByOwnerId.set(ownerStatementId, branch);
    if (branch === null) return;
    const owner = owners.find((candidate) => candidate.branch === branch);
    // A conditional without an explicit else branch has no frame to open for
    // the else result. The branch is still recorded so its guarded versions
    // remain inactive; only the then frame needs lexical lifetime metadata.
    if (!owner) return;
    frames.push({ scopeId: owner.scopeId, exitSourceOrder: owner.exitSourceOrder, localBindingIds: new Set() });
  };

  const finalize = (
    position: BindingReadPosition,
    dependencyExecutionPositionByVersionId?: ReadonlyMap<BindingVersionId, number>,
    dependencyScheduledPrerequisiteVersionIdsByVersionId?: ReadonlyMap<BindingVersionId, readonly BindingVersionId[]>
  ): LinearMutationEvaluation => {
    advanceTo(position, dependencyExecutionPositionByVersionId, true, undefined, dependencyScheduledPrerequisiteVersionIdsByVersionId);
    retainedDependencyScopes.clear();
    retireFramesBefore(position.sourceOrder);
    return {
      resultsByBindingId: new Map(finalBindingOrder.flatMap((bindingId) => {
        const result = currentByBindingId.get(bindingId);
        return result ? [[bindingId, result] as const] : [];
      })),
      historyByVersionId: new Map(historyByVersionId)
    };
  };

  const runForGroup: IncrementalLinearMutationEvaluator["runForGroup"] = (plan, executeStatement) => {
    const loopVersions = loopVersionsFor(plan.ownerStatementId);
    const frameDemands=plan.frameDemands;
    let ordinaryDemand:ReadonlySet<string>|undefined;
    const outerEnvironment = activeLoopEnvironment;
    const environment = outerEnvironment ?? createForGroupExecutionEnvironment(currentByBindingId);
    const immutableCarryPlan: ImmutableForGroupPlan | undefined = graph.immutableForGroups?.get(plan.ownerStatementId);
    if (immutableCarryPlan) {
      // Carry declarations are lexical immutable bindings, not per-iteration
      // declarations. Materialize each initializer once into the loop's
      // surrounding slot map before the first iteration (also covering the
      // zero-iteration case).
      const seeds = reads && new Map<string, string>();
      for (const carry of immutableCarryPlan.carries) {
        if(!moduleBindingIsDemanded(carry.bindingId)||plan.allowsCarrySeed?.(carry.bindingId)===false){environment.seed(carry.bindingId,unavailable(carry.bindingId));continue;}
        const lookupBinding = (bindingId: BindingId): ScalarEvaluation => {
          reads?.read(`binding:${bindingId}`);
          const local = environment.read(bindingId);
          if (typeof local === "number") {
            return { status: "ok", type: { kind: "number" }, value: { kind: "number", value: local } };
          }
          return local ?? resolveCurrent(bindingId);
        };
        const evaluate = () => evaluateTypedExpression(carry.initializer, {
          ...(collectionResolver ? collectionResolver.environmentFor(carry.nextSourceOrder) : {}),
          ...(resolveCollectionLength ? {
            lookupCollectionLength: (collectionValueId: string) =>
              resolveCollectionLength(collectionValueId, carry.nextSourceOrder) ??
              collectionResolver?.environmentFor(carry.nextSourceOrder).lookupCollectionLength?.(collectionValueId)
          } : {}),
          ...(resolveGeometryProperty ? { lookupGeometryProperty: (reference) => resolveGeometryProperty(reference, carry.nextSourceOrder) } : {}),
          ...(resolveGeometryTarget ? { lookupGeometryTarget: (target) => resolveGeometryTarget(target, carry.nextSourceOrder) } : {}),
          lookupBinding
        });
        const evaluation = reads ? reads.carry(carry.bindingId, seeds!, evaluate) : evaluate();
        const published=resultForDeclaredType(evaluation,carry.declaredType);
        environment.seed(carry.bindingId,published);
        const selected=plan.inspectionCarryPhase;
        if(selected?.kind==="seed"&&selected.bindingId===carry.bindingId&&selected.nextBindingId===carry.nextBindingId&&
            environment.read(carry.bindingId)===published)selected.onCommitted(published);
      }
      for (const carry of immutableCarryPlan.collectionCarries ?? []) {
        if(plan.allowsCarrySeed?.(carry.bindingId)===false){collectionCarrySnapshots.delete(carry.collectionValueId);continue;}
        reads?.carry(carry.collectionValueId, seeds!, () => reads.read(`binding:${carry.initializerValueId}`));
        collectionCarrySnapshots.set(carry.collectionValueId, {
          valueId: carry.initializerValueId,
          localBindings: new Map()
        });
      }
      reads?.commitCarries(seeds!);
    }
    let versionIndex = 0;
    let activeIterationIndex = -1;
    const iterationConditionalResults = new Map<string, "then" | "else" | null>();
    const isInputSlot = (version: BindingVersion) => version.bindingId.startsWith("binding:numeric-construction-input:");
    const activeBindingPrerequisites = plan.activeBindingPrerequisites;
    const ordinaryFrame = moduleDemand && !frameDemands;
    const loopBindingVersions = activeBindingPrerequisites && (ordinaryFrame || loopVersions.some(isInputSlot))
      ? new Map(loopVersions.map(version => [version.bindingId, version]))
      : undefined;
    const executed = new Set<BindingVersionId>();
    const retainedVersions=new Set<BindingVersionId>();
    type DeferredFrameEvent =
      | {kind:"binding";version:BindingVersion}
      | {kind:"element";statement:ForGroupExecutionStatement};
    let deferred:DeferredFrameEvent[] = [];
    const bindingOmitted = (version:BindingVersion) =>
      ordinaryDemand && (moduleDemand?.sparse.has(version.bindingId)||plan.ordinaryFrameBindingRequiresDemand?.(version.bindingId)) &&
        !ordinaryDemand.has(`binding:${version.bindingId}`);
    const executeOnce = (version: BindingVersion, frame: ForGroupExecutionFrame<ScalarEvaluation>) => {
      if(bindingOmitted(version))return;
      const demanded = ordinaryDemand && moduleDemand?.sparse.has(version.bindingId)
        ? ordinaryDemand.has(`binding:${version.bindingId}`)
        : moduleBindingIsDemanded(version.bindingId);
      if (!demanded) return;
      if(retainedVersions.has(version.id))return;
      if (!loopBindingVersions || !executed.has(version.id)) {
        const selected = plan.inspectionDeclaration;
        const sequence=loopExecutionSequence++;
        if(plan.retainVersion?.(version,frame,context=>withRetainedOrderedFrame(context,()=>{
          executeLoopVersion(version,context.frame,undefined,sequence);
          const value=context.frame.read(version.bindingId);
          return typeof value==="number"?{status:"ok",type:{kind:"number"},value:{kind:"number",value}}:value;
        }))){
          retainedVersions.add(version.id);return;
        }
        if (loopBindingVersions) executed.add(version.id);
        executeLoopVersion(version, frame, selected?.versionId === version.id ? selected : undefined,sequence);
      }
    };
    // Resolve the compiler's guards using this iteration's bindings. A
    // controller can read a slot released by a previous pass, so retry only
    // when the current walk executed a new version.
    const prepareFrameInputs = (endpointId: string, sourceOrder: number, frame: ForGroupExecutionFrame<ScalarEvaluation>) => {
      if (!loopBindingVersions || !activeBindingPrerequisites) return;
      type Visit = { kind: "dependencies"; endpoint: string; order: number } |
        { kind: "enter" | "exit"; version: BindingVersion };
      for (;;) {
        const stack: Visit[] = [{ kind: "dependencies", endpoint: endpointId, order: sourceOrder }];
        const visiting = new Set<BindingVersionId>();
        const ready = new Set<BindingVersionId>();
        const adjacency = new Map<string, ReturnType<typeof activeBindingPrerequisites>>();
        const blocked = new Set<BindingId>();
        const ordered: BindingVersion[] = [];
        let reachesInput = false;
        while (stack.length) {
          const step = stack.pop()!;
          if (step.kind === "dependencies") {
            const prerequisites = activeBindingPrerequisites(step.endpoint, (expression, locals) => evaluateFrameExpression(expression, step.order, locals));
            adjacency.set(step.endpoint, prerequisites);
            for (let i = prerequisites.bindings.length - 1; i >= 0; i--) {
              const version = loopBindingVersions.get(prerequisites.bindings[i]!);
              if (version) stack.push({ kind: "enter", version });
            }
          } else if (step.kind === "enter") {
            const { version } = step;
            if(bindingOmitted(version))continue;
            // Only a statement branch already selected in this frame may
            // release its hidden input slot ahead of the source cursor.
            if (activeControl(version, true) !== "active") {
              blocked.add(version.bindingId);
              continue;
            }
            reachesInput ||= isInputSlot(version);
            if (ready.has(version.id) || (executed.has(version.id) && isInputSlot(version))) continue;
            if (visiting.has(version.id)) return;
            visiting.add(version.id);
            stack.push({ kind: "exit", version }, { kind: "dependencies", endpoint: `binding:${version.bindingId}`, order: version.sourceOrder });
          } else {
            const { version } = step;
            visiting.delete(version.id);
            ready.add(version.id);
            if (executed.has(version.id)) continue;
            const prerequisites = adjacency.get(`binding:${version.bindingId}`);
            if (prerequisites?.pending || prerequisites?.bindings.some(id => blocked.has(id))) blocked.add(version.bindingId);
            else ordered.push(version);
          }
        }
        if ((!ordinaryFrame && !ordinaryDemand && !reachesInput) || !ordered.length) return;
        for (const version of ordered) executeOnce(version, frame);
        if (!blocked.size && !adjacency.get(endpointId)?.pending) return;
      }
    };
    const evaluateInFrame = (frame: ForGroupExecutionFrame<ScalarEvaluation>, sourceOrder: number) =>
      (expression: TypedScalarExpression, consumerSourceOrder?: number) => {
        const locals = new Map<BindingId, ScalarEvaluation>();
        for (const [id, value] of frame.visibleBindings()) {
          locals.set(id as BindingId, typeof value === "number"
            ? { status: "ok", type: { kind: "number" }, value: { kind: "number", value } }
            : value);
        }
        return evaluateFrameExpression(expression, consumerSourceOrder ?? sourceOrder, locals);
      };
    const recordActualFrameReceipt = (frame: ForGroupExecutionFrame<ScalarEvaluation>, sourceOrder: number, sourceEndpoint: string) =>
      plan.frameReceipt?.(activeIterationIndex, evaluateInFrame(frame, sourceOrder), sourceEndpoint) ?? false;
    const runVersionsBefore = (sourceOrder: number, frame: ForGroupExecutionFrame<ScalarEvaluation>) => {
      while (versionIndex < loopVersions.length && loopVersions[versionIndex].sourceOrder < sourceOrder) {
        const version = loopVersions[versionIndex];
        versionIndex += 1;
        // Indexed readers may request a subset of an ordinary frame. They
        // cannot narrow the bindings needed by the frame's own readers.
        if (executed.has(version.id) || (!ordinaryDemand && frameDemands &&
            !frameDemands.get(activeIterationIndex)?.has(`binding:${version.bindingId}`))) continue;
        if(bindingOmitted(version)){
          deferred.push({kind:"binding",version});
          continue;
        }
        if(recordActualFrameReceipt(frame,version.sourceOrder,`binding:${version.bindingId}`))return false;
        prepareFrameInputs(`binding:${version.bindingId}`, version.sourceOrder, frame);
        executeOnce(version, frame);
      }
      return true;
    };
    // The regular cursor must never traverse this loop's static body versions.
    // Keep unrelated versions in the cursor: a projected Module source order
    // can place a valid outer binding before the loop's exit position even
    // when the loop element is visited first.
    if (!outerEnvironment) {
      const exit = plan.statements.find((statement) => statement.kind === "exit")?.sourceOrder;
      if (exit !== undefined) {
        while (nextVersionIndex < graph.versions.length && graph.versions[nextVersionIndex].sourceOrder < exit) {
          const version = graph.versions[nextVersionIndex];
          const ownedByLoop = version.control.ownerChain.some((owner) =>
            owner.kind === "forGroup" && owner.ownerStatementId === plan.ownerStatementId
          );
          if (!ownedByLoop) break;
          nextVersionIndex += 1;
        }
      }
    }
    activeLoopEnvironment = environment;
    loopConditionalResults.push(iterationConditionalResults);
    try {
      const outcome = environment.run<ForGroupExecutionStatement>({
        loopScopeId: plan.loopScopeId,
        iterationBindingId: plan.iterationBindingId,
        iterationValues: plan.iterationValues,
        ...(plan.iterationValueOverrides ? { iterationValueOverrides: plan.iterationValueOverrides } : {}),
        ...(plan.iterationRecordFieldOverrides ? { iterationRecordFieldOverrides: plan.iterationRecordFieldOverrides } : {}),
        ...(plan.readIterationRecordFields ? { readIterationRecordFields: plan.readIterationRecordFields } : {}),
        generatedStatements: plan.statements,
        ...(immutableCarryPlan || plan.onIterationComplete || plan.onInspectionCommitted ? {
          onIterationComplete: (frame, context) => {
            if (!immutableCarryPlan && !plan.onIterationComplete) {
              plan.onInspectionCommitted?.(frame, context);
              return "completed";
            }
            const commits = reads && new Map<string, string>();
            const incomingBindings = new Map<BindingId, ScalarEvaluation>();
            if (immutableCarryPlan) {
            const collectionSnapshot = new Map(collectionCarrySnapshots);
            activeCollectionCarrySnapshots = collectionSnapshot;
            const snapshot = new Map<BindingId, ScalarEvaluation>();
            for (const carry of immutableCarryPlan.carries) {
        if(!moduleBindingIsDemanded(carry.bindingId))continue;
              const value = frame.read(carry.bindingId);
              snapshot.set(carry.bindingId, typeof value === "number"
                ? { status: "ok", type: { kind: "number" }, value: { kind: "number", value } }
                : value ?? unavailable(carry.bindingId));
            }
            for (const [bindingId, value] of frame.visibleBindings()) {
              incomingBindings.set(bindingId as BindingId, typeof value === "number"
                ? { status: "ok", type: { kind: "number" }, value: { kind: "number", value } }
                : value);
            }
            if(plan.frameReceipt?.(context.iterationIndex,expression=>evaluateFrameExpression(expression,
              immutableCarryPlan.carries[0]?.nextSourceOrder??0,incomingBindings)))return "stopped";
            const nextValues = new Map<BindingId, ScalarEvaluation>();
            for (const carry of immutableCarryPlan.carries) {
        if(!moduleBindingIsDemanded(carry.bindingId)||plan.allowsCarryNext?.(context.iterationIndex,carry.bindingId)===false)continue;
              const evaluate = () => evaluateTypedExpression(carry.nextExpression, {
                ...(collectionResolver ? collectionResolver.environmentFor(carry.nextSourceOrder) : {}),
                ...(resolveCollectionLength ? {
                  lookupCollectionLength: (collectionValueId: string) =>
                    resolveCollectionLength(collectionValueId, carry.nextSourceOrder) ??
                    collectionResolver?.environmentFor(carry.nextSourceOrder).lookupCollectionLength?.(collectionValueId)
                } : {}),
                ...(resolveGeometryProperty ? { lookupGeometryProperty: (reference) => resolveGeometryProperty(reference, carry.nextSourceOrder) } : {}),
                ...(resolveGeometryTarget ? { lookupGeometryTarget: (target) => resolveGeometryTarget(target, carry.nextSourceOrder) } : {}),
                lookupBinding: (bindingId) => {
                  reads?.read(`binding:${bindingId}`);
                  return snapshot.get(bindingId) ?? (() => {
                  const value = environment.read(bindingId) ?? frame.read(bindingId);
                  return typeof value === "number"
                    ? { status: "ok", type: { kind: "number" }, value: { kind: "number", value } }
                    : value ?? unavailable(bindingId);
                  })();
                }
              });
              const evaluation = reads ? reads.carry(carry.bindingId, commits!, evaluate) : evaluate();
              nextValues.set(carry.bindingId, resultForDeclaredType(evaluation, carry.declaredType));
            }
            for (const [bindingId, value] of nextValues) {
              frame.commit(bindingId,value);
              const selected=plan.inspectionCarryPhase;
              if(selected?.kind==="next"&&selected.bindingId===bindingId&&frame.read(bindingId)===value){
                const carry=immutableCarryPlan.carries.find(entry=>entry.bindingId===bindingId);
                if(carry?.nextBindingId===selected.nextBindingId)selected.onCommitted(value);
              }
            }
            const collectionNextSnapshots = (immutableCarryPlan.collectionCarries ?? []).filter(carry=>plan.allowsCarryNext?.(context.iterationIndex,carry.bindingId)!==false).map((carry) => {
              const evaluate = () => {
                const snapshot = materializeCollectionSnapshot(carry.nextValueId, collectionSnapshot, incomingBindings);
                if (snapshot) reads?.captureBindings(snapshot.localBindings.keys());
                return snapshot;
              };
              const value = reads ? reads.carry(carry.collectionValueId, commits!, evaluate) : evaluate();
              return [carry.collectionValueId, value] as const;
            });
            for (const [collectionValueId, snapshot] of collectionNextSnapshots) {
              if (snapshot === undefined) collectionCarrySnapshots.delete(collectionValueId);
              else collectionCarrySnapshots.set(collectionValueId, snapshot);
            }
            activeCollectionCarrySnapshots = collectionCarrySnapshots;
            } else {
              for (const [bindingId, value] of frame.visibleBindings()) {
                incomingBindings.set(bindingId as BindingId, typeof value === "number"
                  ? { status: "ok", type: { kind: "number" }, value: { kind: "number", value } }
                  : value);
              }
            }
            const completion = plan.onIterationComplete?.(frame, context, incomingBindings) ?? "completed";
            reads?.commitCarries(commits!);
            if (completion === "completed") plan.onInspectionCommitted?.(frame, context);
            return completion;
          }
        } : {})
      }, (_frame: ForGroupExecutionFrame<ScalarEvaluation>, context: ForGroupIterationContext<ForGroupExecutionStatement>) => {
        // Each iteration replays only its own source-ordered loop body. No
        // generated payload carries an environment; the core frame is shared.
        if (activeIterationIndex !== context.iterationIndex) {
          activeIterationIndex = context.iterationIndex;
          plan.onIterationStart?.(context.iterationIndex);
          versionIndex = 0;
          executed.clear();
          retainedVersions.clear();
          iterationConditionalResults.clear();
          deferred=[];
        }
        const previousDemand=ordinaryDemand;
        ordinaryDemand = plan.ordinaryFrameDemand?.(evaluateInFrame(_frame, context.statement.sourceOrder));
        // A newly selected lexical branch may require a sparse provider
        // whose authored position was traversed while its demand was pending.
        // Revisit only those deferred scheduler events in their original
        // order, inside this still-active frame, before the next consumer.
        for(let index=0;ordinaryDemand!==previousDemand&&index<deferred.length;){
          const event=deferred[index]!;
          const endpoint=event.kind==="binding"?`binding:${event.version.bindingId}`:`element:${event.statement.templateElementId}`;
          if(!ordinaryDemand?.has(endpoint)){index++;continue;}
          deferred.splice(index,1);
          if(event.kind==="binding"){
            if(executed.has(event.version.id))continue;
            if(recordActualFrameReceipt(_frame,event.version.sourceOrder,endpoint))return "stopped";
            prepareFrameInputs(endpoint,event.version.sourceOrder,_frame);
            executeOnce(event.version,_frame);
          }else{
            if(recordActualFrameReceipt(_frame,event.statement.sourceOrder,endpoint))return "stopped";
            prepareFrameInputs(endpoint,event.statement.sourceOrder,_frame);
            if(executeStatement(event.statement,{...context,frame:_frame})==="stopped")return "stopped";
            ordinaryDemand=plan.ordinaryFrameDemand?.(evaluateInFrame(_frame,context.statement.sourceOrder));
            index=0;
          }
        }
        if(!runVersionsBefore(context.statement.sourceOrder, _frame)||(context.statement.templateElementId&&recordActualFrameReceipt(_frame,context.statement.sourceOrder,`element:${context.statement.templateElementId}`)))return "stopped";
        if(ordinaryDemand&&context.statement.kind==="exit"){
          for(const key of ordinaryDemand){
            if(!key.startsWith("binding:"))continue;
            const id=key.slice("binding:".length);
            const value=_frame.read(id);
            if (value && typeof value !== "number") plan.onDemandedBinding?.(id, value.status === "error");
          }
        }
        if(context.statement.templateElementId && ordinaryDemand && !ordinaryDemand.has(`element:${context.statement.templateElementId}`)){
          deferred.push({kind:"element",statement:context.statement});
        }else if (context.statement.templateElementId && (ordinaryDemand || !frameDemands ||
            frameDemands.get(context.iterationIndex)?.has(`element:${context.statement.templateElementId}`)))
          prepareFrameInputs(`element:${context.statement.templateElementId}`, context.statement.sourceOrder, _frame);
        return executeStatement(context.statement, {...context,frame:_frame});
      });
      if (!outerEnvironment && !(outcome==="stopped"&&plan.frameReceipt)) {
        for (const [bindingId, value] of environment.finalValues()) currentByBindingId.set(bindingId, value);
      }
      return outcome;
    } finally {
      loopConditionalResults.pop();
      activeLoopEnvironment = outerEnvironment;
    }
  };

  return {
    setModuleDemand,
    advanceTo,
    registerConditionalResult,
    hasCollectionCarrySnapshot:(id:string)=>activeCollectionCarrySnapshots.has(id),
    retainOrderedFrame:(frame,selection)=>captureRetainedOrderedFrame(frame,selection,conditionalResultFor,activeCollectionCarrySnapshots),
    withRetainedOrderedFrame,
    resolveCurrent,
    peekCurrent:id=>currentByBindingId.get(id),
    resolveCollectionValueId: (collectionValueId, sourceOrder) =>
      resolveCollectionCarrySnapshot(collectionValueId, sourceOrder, activeCollectionCarrySnapshots)?.valueId,
    resolveCollectionSnapshot: (collectionValueId, sourceOrder) => {
      reads?.read(`binding:${collectionValueId}`);
      return resolveCollectionCarrySnapshot(collectionValueId, sourceOrder, activeCollectionCarrySnapshots);
    },
    resolveCollectionIndex: (collectionValueId, index, elementType, collectionLength, targetSourceOrder, sourceOrder,localBindings) => {
      const lookup = collectionResolver?.environmentFor(sourceOrder,localBindings).lookupCollectionIndex;
      if (!lookup) {
        return { status: "error", type: elementType, issueCode: "evaluation-collection-index-unavailable" };
      }
      return lookup(collectionValueId, index, elementType, collectionLength, targetSourceOrder);
    },
    resolveCollectionLength: (collectionValueId, sourceOrder,localBindings) =>
      collectionResolver?.environmentFor(sourceOrder,localBindings).lookupCollectionLength?.(collectionValueId),
    resolveCollectionLengthEvaluation: (collectionValueId, sourceOrder,localBindings) =>
      collectionResolver?.environmentFor(sourceOrder,localBindings).lookupCollectionLengthEvaluation?.(collectionValueId),
    finalize,
    runForGroup
  };
};
